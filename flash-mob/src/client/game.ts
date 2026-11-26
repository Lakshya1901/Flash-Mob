import { navigateTo, showForm } from '@devvit/web/client';
import { caption, clamp, createCamera, dayAt, edition, evaluate, fps, gags, grade, reference, scoopHeadlines, venues,
  type Assignment, type Camera, type Command, type Edition, type Exposure, type InputKind } from '../shared/roll.ts';
import type { BoardRow, Bootstrap, Mode, Published, Run, Score } from '../shared/contracts.ts';
import { clearLocal, el, errorMessage, isLocal, loadDesk, readLocal, request, RequestError, writeLocal } from './api.ts';
import { loadArt, paint, reprint, targetX, width, type Art } from './scene.ts';
import { Sound } from './sound.ts';

const button = (id: string) => el<HTMLButtonElement>(id);
const world = document.querySelector<HTMLCanvasElement>('.world')!;
const camera = el('camera');
const aperture = el('aperture');
const modal = el<HTMLDialogElement>('modal');
const dialogBody = el('dialog-body');
const sound = new Sound();
type Stage = 'loading' | 'ready' | 'active' | 'print' | 'result';
type Desk = Pick<Bootstrap, 'edition' | 'archive' | 'signedIn' | 'identity' | 'subreddit' | 'streak' | 'standing' | 'run'> & Partial<Pick<Bootstrap, 'frontPage'>>;
type SavedRoll = { run: Run; standing?: Score; streak?: number };

let stage: Stage = 'loading';
let desk: Desk;
let deck: Edition;
let art: Art;
let mode: Mode;
let run: Run | undefined;
let standing: Score | undefined;
let shots: Exposure[] = [];
let prints: HTMLCanvasElement[] = [];
let commands: Command[] = [];
let lastFrame: Camera;
let assignment: Assignment;
let advanceCamera: ReturnType<typeof createCamera>;
let animation: number | undefined;
let lesson = false;
let tick = 0;
let aim = 0;
let flash = false;
let reverse = false;
let previousTime = 0;
let carry = 0;
let activeKey = '';
let drag: { id: number; x: number; aim: number } | undefined;
let favorite = 0;
let blocked = false;
let saving: Promise<void> | undefined;
let acknowledged = false;
let saveMessage = '';
let joined = false;
let firstUse = !readLocal<boolean>('camera-hint');

const set = (id: string, text: string) => {
  const node = el(id);
  if (node.textContent !== text) node.textContent = text;
};
const hidden = (id: string, yes: boolean) => { el(id).hidden = yes; };
const dayKey = (day: string) => 'outbox:' + desk.identity + ':' + day;
const deskKey = 'desk';
const issueName = () => 'ED. ' + String(deck.number).padStart(2, '0') + ' · ' + deck.day.slice(5).replace('-', '/');

function copyPhoto(source: HTMLCanvasElement) {
  const clone = document.createElement('canvas');
  clone.width = source.width;
  clone.height = source.height;
  clone.className = 'photo';
  clone.getContext('2d', { alpha: false })!.drawImage(source, 0, 0);
  return clone;
}

function meaningful() {
  sound.unlock();
  if (firstUse) {
    firstUse = false;
    writeLocal('camera-hint', true);
    hidden('tip', true);
    camera.classList.remove('first-pan');
  }
}

function mark(stageName: Stage) {
  stage = stageName;
  syncAnimation();
  camera.dataset.stage = stage;
  hidden('play', stage === 'result');
  hidden('contact', stage !== 'result');
  hidden('ready', stage !== 'ready' && stage !== 'loading');
  hidden('print', stage !== 'print');
  hidden('tip', !firstUse || stage !== 'active');
  camera.classList.toggle('first-pan', firstUse && stage === 'active');
  if (stage !== 'active') {
    hidden('lock-label', true);
    hidden('cue', true);
  }
  button('start').disabled = stage === 'loading';
  button('archive-top').disabled = stage === 'loading';
  for (const id of ['flash', 'flip', 'pause', 'shutter']) button(id).disabled = stage !== 'active';
  if (lesson) button('flash').disabled = button('flip').disabled = true;
  button('film').disabled = !prints.length;
}

function openDialog(title: string) {
  set('dialog-title', title);
  dialogBody.replaceChildren();
  if (stage === 'active') releasePan();
  if (!modal.open) modal.showModal();
  syncAnimation();
  return dialogBody;
}

function dialogueText(parent: HTMLElement, text: string) {
  const p = document.createElement('p');
  p.textContent = text;
  parent.append(p);
  return p;
}

function dialogAction(parent: HTMLElement, label: string, action: () => void) {
  const next = document.createElement('button');
  next.className = 'button red';
  next.textContent = label;
  next.addEventListener('click', action);
  parent.append(next);
  return next;
}

function pause() {
  const area = openDialog('Viewfinder paused');
  sound.suspend();
  dialogueText(area, 'The assignment clock will resume when you return.');
  dialogAction(area, 'Resume viewfinder', () => { sound.unlock(); modal.close(); });
}

function refreshControls() {
  button('flash').setAttribute('aria-pressed', String(flash));
  button('flash').setAttribute('aria-label', flash ? 'Disarm flash' : 'Arm flash');
  button('mute').setAttribute('aria-pressed', String(sound.muted));
  button('mute').setAttribute('aria-label', sound.muted ? 'Unmute audio' : 'Mute audio');
  button('flip').setAttribute('aria-pressed', String(reverse));
}

function filmStrip() {
  const strip = el('mini-slots');
  strip.replaceChildren();
  for (let i = 0; i < 3; i++) {
    if (prints[i]) strip.append(copyPhoto(prints[i]));
    else {
      const slot = document.createElement('span');
      slot.textContent = String(i + 1).padStart(2, '0');
      strip.append(slot);
    }
  }
  set('film-count', prints.length + ' of 3');
}

function resetControls() {
  commands = [];
  tick = 0;
  aim = 0;
  flash = false;
  reverse = false;
  activeKey = '';
  drag = undefined;
  previousTime = 0;
  carry = 0;
  refreshControls();
}

function render() {
  const frame = advanceCamera(tick, commands);
  const wasLocked = lastFrame?.lock ?? false;
  paint(world, art, deck, assignment, frame, true);
  lastFrame = frame;
  camera.dataset.tick = String(frame.tick);
  camera.dataset.pan = String(frame.pan);
  camera.dataset.reverse = String(frame.reverse);
  camera.dataset.locked = String(frame.lock);
  const remainder = Math.max(0, (assignment.duration - frame.tick) / fps);
  set('timer', lesson ? 'Untimed' : '0:' + remainder.toFixed(1).padStart(4, '0'));
  el('timer').classList.toggle('urgent', remainder <= 3);

  const focus = targetX(frame);
  const box = el('focus');
  box.style.left = clamp(50 + (focus - width / 2) / width * 100 * (frame.close ? 0.86 : 0.55), 12, 88) + '%';
  hidden('lock-label', stage !== 'active' || !frame.lock);
  hidden('timing-track', lesson);
  if (stage === 'active' && frame.lock) {
    const window = assignment.windows.find(([lo, hi]) => frame.tick >= lo && frame.tick < hi)!;
    const phase = (frame.tick - window[0]) / (window[1] - window[0]);
    el('timing-needle').style.left = (phase * 100) + '%';
    set('lock-text', lesson ? 'Shoot now' : Math.abs(phase - .5) <= .09 ? 'Peak moment' : 'Focus locked');
  }
  if (stage === 'active' && frame.lock && !wasLocked) {
    sound.play('lock');
    set('announcement', 'Focus locked');
  }
  set('lens-label', frame.reverse ? 'REV' : 'FWD');
  const cue = assignment.reverse !== frame.reverse ? '↻ Flip lens' :
    assignment.twist === 'dim' && !frame.flash ? 'ϟ Flash needed' :
    frame.duck ? 'Disarm flash' : frame.blocked ? 'Passing guest' :
    !frame.close ? (focus < width / 2 ? '← Pan left' : 'Pan right →') :
    frame.act ? '' : 'Wait for the tell';
  set('cue', cue);
  hidden('cue', stage !== 'active' || !cue);
}

function ready() {
  lesson = false;
  button('advance').onclick = nextAssignment;
  resetControls();
  filmStrip();
  const index = shots.length;
  assignment = deck.shots[index];
  advanceCamera = createCamera(assignment);
  hidden('lesson', index !== 0 || !firstUse || !!run);
  hidden('finish-lesson', true);
  set('shot-number', 'Assignment 0' + (index + 1) + ' / 03');
  set('assignment', gags[assignment.gag].target);
  set('venue', venues[deck.venue]);
  set('mode-label', mode === 'archive' ? 'Archive practice' : mode === 'practice' ? 'Unranked practice' : 'Today’s roll');
  set('ready-title', index === 0 ? 'On assignment' : ['','The headline','After dark'][index]);
  set('ready-instructions', ['Drag to follow the action. Shoot as the timing needle crosses center. Your best photo could make tomorrow’s front page.', 'Follow the cue and watch for passing guests.',
    'Flip to the reverse lens. Watch for the tell.'][index]);
  set('start', index === 0 ? 'Start roll' : 'Open shutter');
  mark('ready');
  render();
  button('start').focus({ preventScroll: true });
}

function startLesson() {
  lesson = true;
  resetControls();
  // Keep the first scene's framing mechanic in focus for as long as the learner needs.
  assignment = { ...deck.shots[0], twist: 'clear', reverse: false, duration: Infinity, windows: [[0, Infinity], [Infinity, Infinity]] };
  advanceCamera = createCamera(assignment);
  set('shot-number', 'Practice exposure');
  set('assignment', 'Center the clue and take a photo');
  sound.unlock();
  mark('active');
  render();
  button('shutter').focus({ preventScroll: true });
}

async function prepare(day: string, newMode: Mode, previous?: Run) {
  mark('loading');
  blocked = true;
  set('start', 'Loading viewfinder…');
  hidden('lesson', true);
  try {
    const next = edition(day);
    const count = Math.min(next.shots.length, (previous?.shots.length ?? 0) + 1);
    const loaded = await loadArt(next, Array.from({ length: count }, (_, index) => index));
    mode = newMode;
    deck = next;
    art = loaded;
    run = previous;
    standing = newMode === 'official' ? desk.standing : undefined;
    saveMessage = '';
    acknowledged = !!previous?.result;
    shots = previous?.shots.slice() ?? [];
    prints = shots.map((shot, i) => reprint(deck, i, shot, art));
    set('issue', issueName());
    if (shots.length === 3) showResult();
    else ready();
  } catch (error) {
    mark('ready');
    set('ready-title', 'Viewfinder unavailable');
    set('ready-instructions', errorMessage(error));
    set('start', 'Retry loading');
    button('start').onclick = () => { button('start').onclick = null; void prepare(day, newMode, previous); };
  } finally {
    blocked = false;
  }
}

async function begin() {
  if (stage !== 'ready' || blocked || button('start').onclick) return;
  sound.unlock();
  if (mode === 'official' && !run) {
    blocked = true;
    button('start').disabled = true;
    try {
      const saved = await request<Run>('start', {});
      if (saved.day !== deck.day || saved.shots.length) return await prepare(saved.day, 'official', saved);
      run = saved;
    } catch (error) {
      const area = openDialog('Can’t open the daily roll');
      dialogueText(area, errorMessage(error));
      dialogAction(area, 'Play practice', () => { modal.close(); void prepare(deck.day, 'practice'); });
      button('start').disabled = false;
      return;
    } finally { blocked = false; }
  }
  mark('active');
  button('shutter').focus({ preventScroll: true });
}

function control(kind: InputKind, value: number) {
  if (stage !== 'active') return;
  const at = Math.min(assignment.duration, tick + 1);
  const last = commands.findLastIndex(([t, k]) => t === at && k === kind);
  if (last >= 0) commands[last][2] = value;
  else if (lesson || commands.length < 288) commands.push([at, kind, value]);
}

function panTo(value: number) {
  const next = clamp(Math.round(value), -1000, 1000);
  if (next !== aim) { aim = next; control('pan', aim); }
}

function releasePan() {
  if (activeKey) activeKey = '';
  if (stage === 'active') panTo(lastFrame.pan);
}

function toggleFlash() {
  if (stage !== 'active' || modal.open || lesson) return;
  meaningful();
  flash = !flash;
  control('flash', Number(flash));
  refreshControls();
}

function toggleLens() {
  if (stage !== 'active' || modal.open || lesson) return;
  meaningful();
  reverse = !reverse;
  control('flip', Number(reverse));
  sound.play('flip');
  refreshControls();
}

function take(timeout = false) {
  if (stage !== 'active' || modal.open || document.hidden) return;
  const exposure: Exposure = { tick: lastFrame.tick, commands: commands.filter(([t]) => t <= lastFrame.tick), ...(timeout && { timeout: true }) };
  // Render the same moment at print quality before copying the viewfinder.
  paint(world, art, deck, assignment, lastFrame);
  const paper = copyPhoto(world);
  if (!lesson) {
    shots.push(exposure);
    prints.push(paper);
  }
  mark('print');
  const bloom = camera.querySelector('.shutter-bloom')!;
  bloom.classList.remove('fired');
  void (bloom as HTMLElement).offsetHeight;
  if (!timeout) bloom.classList.add('fired');
  sound.play(timeout ? 'print' : 'shutter');
  el('developing').replaceChildren(copyPhoto(paper));
  if (lesson) {
    const delta = lastFrame.target - lastFrame.pan;
    const caught = lastFrame.lock;
    set('print-caption', caught ? 'You caught it. On the daily roll, shoot when the timing needle crosses the middle.' :
      Math.abs(delta) > 86 ? 'The clue is ' + (delta < 0 ? 'left' : 'right') + ' of center. Pan toward it and wait for “Shoot now.”' :
        'The clue is centered. Give the camera a moment to lock before shooting.');
    set('advance', caught ? 'Back to today’s roll' : 'Try the practice shot again');
    hidden('finish-lesson', caught);
    button('advance').onclick = caught ? ready : startLesson;
    button('advance').focus({ preventScroll: true });
    return;
  }
  set('print-caption', caption(assignment, evaluate(assignment, exposure)));
  if (shots.length < 3) void loadArt(deck, shots.length).catch(() => undefined);
  set('advance', shots.length === 3 ? 'See contact sheet →' : 'Next assignment →');
  filmStrip();
  button('advance').focus({ preventScroll: true });
  if (mode === 'official' && run) {
    run = { ...run, shots: shots.slice() };
    writeLocal(dayKey(run.day), run);
    writeLocal(deskKey, { ...desk, run });
    void save();
  }
}

function save() {
  if (saving) return saving;
  if (!desk.identity) return Promise.resolve();
  const today = desk.edition.day;
  const current = readLocal<Run>(dayKey(today));
  const prior = readLocal<Run>(dayKey(dayAt(-1, today)));
  const pending = current ?? prior;
  if (!pending) return Promise.resolve();
  const key = dayKey(pending.day);
  saving = (async () => {
    let retry = false;
    try {
      const saved = await request<SavedRoll>('checkpoint', pending);
      const newer = readLocal<Run>(key);
      const newerPrefix = newer?.id === pending.id && newer.shots.length > saved.run.shots.length;
      if (!newerPrefix && newer?.id === pending.id) clearLocal(key);
      retry = newerPrefix || !!readLocal<Run>(dayKey(pending.day === today ? dayAt(-1, today) : today));
      if (mode === 'official' && run?.id === saved.run.id) {
        if (saved.run.result) {
          run = saved.run;
          standing = saved.standing;
          acknowledged = true;
        }
        if (saved.streak !== undefined) desk.streak = saved.streak;
        writeLocal(deskKey, { ...desk, run: run && run.shots.length > saved.run.shots.length ? run : saved.run });
        saveMessage = '';
      }
    } catch (error) {
      if (error instanceof RequestError && error.status === 409 && pending.day !== today) {
        clearLocal(key);
        retry = !!readLocal<Run>(dayKey(today));
      }
      if (mode === 'official' && run?.id === pending.id) {
        saveMessage = error instanceof RequestError ? error.message : 'Roll stored on this device. It will retry when you reconnect.';
      }
    } finally {
      saving = undefined;
      if (stage === 'result') resultStatus();
      if (retry) void save();
    }
  })();
  return saving;
}

function resultStatus() {
  const detail = acknowledged && standing ? (standing.players > 1 ? standing.percentile + '%' : 'First roll') : '—';
  set('percentile', detail);
  set('streak', String(desk.streak) + (desk.streak === 1 ? ' day' : ' days'));
  set('save-state', saveMessage || (mode === 'official' && !acknowledged ? 'Saving your roll…' : ''));
  button('publish').disabled = mode !== 'official' || !acknowledged;
  if (run?.share && mode === 'official') set('publish', 'Open published scoop');
  else if (mode !== 'official') set('publish', 'Scoop publishing is for daily rolls');
  else set('publish', 'Publish Scoop to Comments');
}

function select(index: number) {
  favorite = index;
  if (mode === 'official' && run) writeLocal('favorite:' + run.id, index);
  const slot = deck.shots[index];
  const result = evaluate(slot, shots[index]);
  document.querySelectorAll<HTMLButtonElement>('#frames button').forEach((node, i) => {
    node.setAttribute('aria-pressed', String(i === index));
  });
  set('photo-meta', 'Shot 0' + (index + 1) + ' · ' + (shots[index].tick / fps).toFixed(1) + 's');
  set('result-title', result.reason === 'caught' ? gags[slot.gag].headline : shots[index].timeout ? 'Missed deadline' : 'The One That Got Away');
  set('caption', caption(slot, result));
  set('timing', result.timing + ' / 60');
  set('framing', result.framing + ' / 40');
}

function showResult() {
  mark('result');
  const total = shots.reduce((score, shot, i) => score + evaluate(deck.shots[i], shot).score, 0);
  set('result-mode', mode === 'official' ? 'The evening edition' : mode === 'archive' ? 'Archive practice' : 'Unranked practice');
  set('result-score', String(total));
  set('grade', grade(total));
  const frames = el('frames');
  frames.replaceChildren();
  prints.forEach((paper, i) => {
    const choice = document.createElement('button');
    choice.type = 'button';
    choice.setAttribute('aria-label', 'Select exposure ' + (i + 1));
    const label = document.createElement('span');
    const result = evaluate(deck.shots[i], shots[i]);
    label.textContent = '0' + (i + 1) + (shots[i].timeout ? ' · LATE' : ' · ' + result.score + ' PTS');
    choice.append(paper, label);
    choice.onclick = () => select(i);
    frames.append(choice);
  });
  select(run ? (readLocal<number>('favorite:' + run.id) ?? 0) : 0);
  resultStatus();
}

function showFilm(selected = false) {
  const area = openDialog(selected ? 'Selected exposure' : 'Film roll');
  if (selected) {
    area.append(copyPhoto(prints[favorite]));
    const note = dialogueText(area, el('caption').textContent ?? '');
    const slot = deck.shots[favorite];
    const taken = shots[favorite];
    const middle = ([lo, hi]: readonly number[]) => (lo + hi) / 2;
    const nearest = Math.abs(taken.tick - middle(slot.windows[0])) <= Math.abs(taken.tick - middle(slot.windows[1])) ? 0 : 1;
    const ideal = reference(slot, nearest);
    const comparison = dialogAction(area, 'See the editor’s frame', () => {
      const showEditor = comparison.getAttribute('aria-pressed') !== 'true';
      const image = showEditor ? reprint(deck, favorite, ideal, art) : copyPhoto(prints[favorite]);
      image.setAttribute('aria-label', showEditor ? 'Editor’s reference photograph' : 'Your photograph');
      area.querySelector('canvas')!.replaceWith(image);
      comparison.setAttribute('aria-pressed', String(showEditor));
      comparison.textContent = showEditor ? 'See your frame' : 'See the editor’s frame';
      const delta = taken.tick - ideal.tick;
      const difference = delta === 0 ? 'right at the peak' : (Math.abs(delta) / fps).toFixed(2) + 's ' + (delta > 0 ? 'after' : 'before') + ' the peak';
      note.textContent = showEditor ? 'Editor’s frame at ' + (ideal.tick / fps).toFixed(2) + 's. ' +
        (taken.timeout ? 'Your shutter timed out.' : 'Your shutter fired ' + difference + '.') : caption(slot, evaluate(slot, taken));
    });
    comparison.setAttribute('aria-pressed', 'false');
  } else {
    const photos = document.createElement('div');
    photos.className = 'dialog-photos';
    photos.append(...prints.map(copyPhoto));
    area.append(photos);
    dialogueText(area, 'The assignment clock is paused while you inspect the film.');
  }
  dialogAction(area, selected ? 'Back to contact sheet' : 'Back to viewfinder', () => modal.close());
}

function archive() {
  if (!desk) return;
  const area = openDialog('Edition archive');
  const tomorrow = edition(dayAt(1, desk.edition.day));
  dialogueText(area, 'Next at 00:00 UTC · ' + venues[tomorrow.venue]);
  const front = desk.frontPage;
  if (front?.status === 'winner') {
    const winner = dialogAction(area, 'Read yesterday’s front page', async () => {
      const issue = openDialog(front.title ?? 'Yesterday’s front page');
      dialogueText(issue, 'Photo by u/' + front.username + ' · ' + front.day);
      const back = dialogAction(issue, 'Back to archive', archive);
      try {
        const previous = edition(front.day);
        const assets = await loadArt(previous, front.shot);
        const image = reprint(previous, front.shot, front.exposure, assets);
        image.setAttribute('aria-label', 'Winning photograph by ' + front.username);
        if (issue.contains(back)) issue.prepend(image);
      } catch { if (issue.contains(back)) dialogueText(issue, 'The photograph could not be loaded.'); }
    });
    winner.className = 'text-button';
  }
  const items = [desk.edition, ...desk.archive];
  items.forEach((value, index) => {
    const row = document.createElement('div');
    row.className = 'dialog-row';
    const name = document.createElement('span');
    name.textContent = index ? 'Ed. ' + value.number + ' · ' + venues[value.venue] : 'Today · ' + venues[value.venue];
    const play = document.createElement('button');
    play.className = 'text-button';
    play.textContent = index ? 'Play ' + value.day.slice(5) : 'Open today';
    play.onclick = async () => {
      modal.close();
      if (value.day === deck.day && index === 0 && mode === 'official') return;
      if (index) return void prepare(value.day, 'archive');
      const fresh = await loadDesk().catch(() => undefined);
      if (fresh) desk = fresh;
      await prepare(desk.edition.day, desk.signedIn ? 'official' : 'practice', desk.run);
    };
    row.append(name, play);
    area.append(row);
  });
}

async function leaderboard() {
  const area = openDialog('Daily standings');
  const loading = dialogueText(area, 'Loading today’s roll scores…');
  try {
    let board = await request<BoardRow[]>('standings');
    loading.remove();
    if (!board.length) {
      dialogueText(area, 'Sample standings · Daily scores will appear here.');
      board = [{ rank: 1, score: 276, name: 'Count Archive' }, { rank: 2, score: 230, name: 'Evening Ledger' }];
    }
    const list = document.createElement('div');
    board.forEach(({ rank, score, name }) => {
      const row = document.createElement('div');
      row.className = 'dialog-row';
      const left = document.createElement('span');
      left.textContent = rank + ' · ' + name;
      const right = document.createElement('strong');
      right.textContent = String(score);
      row.append(left, right);
      list.append(row);
    });
    area.append(list);
  } catch (error) { loading.textContent = errorMessage(error); }
}

async function publish() {
  if (!run || !acknowledged || button('publish').disabled) return;
  if (run.share) {
    if (isLocal()) {
      const area = openDialog('Published scoop');
      dialogueText(area, 'Local comment receipt: ' + run.share.id);
    } else {
      const url = new URL(run.share.url, 'https://www.reddit.com');
      if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
    }
    return;
  }
  const selected = favorite;
  const source = run;
  const area = openDialog('File your front-page pick');
  const shot = deck.shots[selected];
  const options = scoopHeadlines(shot, evaluate(shot, shots[selected]));
  const label = document.createElement('label');
  label.className = 'headline-field';
  label.textContent = 'Choose your headline';
  const menu = document.createElement('select');
  for (const title of options) menu.add(new Option(title));
  label.append(menu);
  area.append(copyPhoto(prints[selected]), label);
  dialogueText(area, 'Your headline goes in a spoiler-tagged comment. The top-scoring scoop puts its photo on tomorrow’s front page.');
  const confirm = dialogAction(area, 'Post my scoop', async () => {
    confirm.disabled = true;
    button('publish').disabled = true;
    try {
      source.share = await request<Published>('publish', { day: source.day, shot: selected, angle: menu.selectedIndex });
      if (desk.edition.day === source.day) {
        desk.run = source;
        writeLocal(deskKey, desk);
      }
      if (run?.id === source.id) {
        run.share = source.share;
        saveMessage = 'Filed for tomorrow’s front page.';
      }
      if (area.contains(confirm)) modal.close();
    } catch (error) {
      if (area.contains(confirm)) dialogueText(area, errorMessage(error));
      confirm.disabled = false;
    } finally { resultStatus(); }
  });
}

async function join() {
  if (joined) return;
  const subreddit = desk.subreddit.replace(/^r\//, '');
  if (!isLocal()) {
    const answer = await showForm({ title: 'Join r/' + subreddit + '?', description: 'Get future Flash Mob editions in your Reddit feed.', fields: [],
      acceptLabel: 'Join', cancelLabel: 'Cancel' }).catch(() => undefined);
    if (answer?.action !== 'SUBMITTED') return;
    await joinConfirmed();
  } else {
    const area = openDialog('Join r/' + subreddit + '?');
    dialogueText(area, 'Join the local playtest community.');
    dialogAction(area, 'Confirm Join', () => { modal.close(); void joinConfirmed(); });
  }
}
async function joinConfirmed() {
  try {
    await request('join', {});
    joined = true;
    button('join').textContent = 'Joined';
  } catch (error) { saveMessage = errorMessage(error); resultStatus(); }
}

async function nextAssignment() {
  sound.unlock();
  if (shots.length === 3) {
    showResult();
    return;
  }
  const next = button('advance');
  if (next.disabled) return;
  next.disabled = true;
  const previousDeck = deck;
  const index = shots.length;
  try {
    const loaded = await loadArt(previousDeck, index);
    if (stage !== 'print' || deck !== previousDeck || shots.length !== index) return;
    for (const [id, person] of loaded.people) art.people.set(id, person);
    ready();
    void begin();
  } catch (error) {
    set('print-caption', errorMessage(error));
  } finally { next.disabled = false; }
}

button('start').addEventListener('click', () => void begin());
button('lesson').onclick = startLesson;
button('finish-lesson').onclick = ready;
button('advance').onclick = nextAssignment;
button('shutter').onclick = () => { meaningful(); take(); };
button('flash').onclick = toggleFlash;
button('flip').onclick = toggleLens;
button('mute').onclick = () => { sound.setMuted(!sound.muted); refreshControls(); };
button('pause').onclick = pause;
button('film').onclick = () => showFilm();
button('inspect-favorite').onclick = () => showFilm(true);
button('archive-top').onclick = archive;
button('practice').onclick = () => void prepare(desk.edition.day, 'practice');
button('board').onclick = () => void leaderboard();
button('publish').onclick = () => void publish();
button('join').onclick = () => void join();
button('close-dialog').onclick = () => { sound.unlock(); modal.close(); };
modal.addEventListener('close', syncAnimation);

aperture.addEventListener('pointerdown', (e) => {
  if (stage !== 'active' || (e.target as HTMLElement).closest('button') || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  meaningful();
  drag = { id: e.pointerId, x: e.clientX, aim: lastFrame.pan };
  aperture.setPointerCapture(e.pointerId);
});
aperture.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return;
  const distance = (e.clientX - drag.x) / world.getBoundingClientRect().width;
  panTo(drag.aim - distance * 1263 * (reverse ? -1 : 1));
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) aperture.addEventListener(name, (e) => {
  if (drag?.id === (e as PointerEvent).pointerId) drag = undefined;
});

document.addEventListener('keydown', (e) => {
  if (stage !== 'active' || modal.open || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space' && (!(e.target instanceof HTMLButtonElement) || e.target === button('shutter'))) {
    e.preventDefault();
    if (!e.repeat) { meaningful(); take(); }
  } else if (e.code === 'KeyF') {
    if (!e.repeat) toggleFlash();
  } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault();
    if (e.repeat) return;
    meaningful();
    activeKey = e.code;
    const dir = e.code === 'ArrowLeft' ? -1 : 1;
    panTo(dir * (reverse ? -1000 : 1000));
  } else if (e.code === 'Escape') pause();
});
document.addEventListener('keyup', (e) => { if (e.code === activeKey) releasePan(); });
document.addEventListener('visibilitychange', () => {
  previousTime = 0;
  if (document.hidden) {
    releasePan();
    drag = undefined;
    sound.suspend();
    if (stage === 'active' && !modal.open) pause();
  }
  syncAnimation();
});
window.addEventListener('blur', releasePan);
window.addEventListener('online', () => { if (desk?.identity) void save(); });

function syncAnimation() {
  if (stage === 'active' && !modal.open && !document.hidden) {
    animation ??= requestAnimationFrame(frame);
  } else {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
    previousTime = 0;
  }
}

function frame(now: number) {
  animation = undefined;
  if (stage === 'active' && !modal.open && !document.hidden) {
    if (previousTime) carry += Math.min(100, now - previousTime);
    const steps = Math.floor(carry * fps / 1000);
    previousTime = now;
    if (steps) {
      carry -= steps * 1000 / fps;
      const finish = assignment.duration;
      tick = Math.min(finish, tick + steps);
      render();
      if (tick >= finish) take(true);
    }
  }
  syncAnimation();
}

async function init() {
  try {
    desk = await loadDesk();
    const outbox = desk.identity ? readLocal<Run>(dayKey(desk.edition.day)) : undefined;
    let previous = desk.run;
    const recover = outbox && previous?.id === outbox.id && previous.shots.length < outbox.shots.length;
    if (recover) previous = outbox;
    writeLocal(deskKey, { ...desk, run: previous });
    await prepare(desk.edition.day, desk.signedIn ? 'official' : 'practice', previous);
    if (desk.identity) void save();
  } catch {
    const saved = readLocal<Desk>(deskKey);
    const day = saved?.edition.day ?? dayAt();
    if (saved?.run && saved.signedIn) {
      desk = saved;
      const pending = readLocal<Run>(dayKey(day));
      await prepare(day, 'official', pending?.id === saved.run.id ? pending : saved.run);
      if (pending) {
        saveMessage = 'Roll stored on this device. It will retry when you reconnect.';
        if (stage === 'result') resultStatus();
      }
    } else {
      desk = { edition: edition(day), archive: Array.from({ length: 5 }, (_, i) => edition(dayAt(-1 - i, day))),
        identity: saved?.identity ?? '', subreddit: saved?.subreddit ?? 'Flash Mob', streak: saved?.streak ?? 0, signedIn: false };
      await prepare(day, 'practice');
    }
  }
}

refreshControls();
filmStrip();
void init();
