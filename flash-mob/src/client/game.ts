import { navigateTo, showForm } from '@devvit/web/client';
import {
  caption,
  clamp,
  createCamera,
  customEdition,
  dayAt,
  edition,
  evaluate,
  evaluateLensRule,
  fps,
  gags,
  grade,
  lensRuleInfo,
  parseCustomScoop,
  reference,
  scoopHeadlines,
  venues,
  type Assignment,
  type Camera,
  type Command,
  type CustomScoop,
  type Edition,
  type Exposure,
  type InputKind,
  type LensRule,
  type ShotResult,
} from '../shared/roll.ts';
import { bonusEdition, bonusLevels, type BonusLevel } from '../shared/levels.ts';
import type { BoardRow, Bootstrap, Mode, Published, Run, ScoopsResponse, Score } from '../shared/contracts.ts';
import { clearLocal, el, errorMessage, isLocal, loadDesk, readLocal, request, RequestError, writeLocal } from './api.ts';
import { height, loadArt, paint, reprint, targetX, targetY, width, type Art } from './scene.ts';
import { Sound } from './sound.ts';

const button = (id: string) => el<HTMLButtonElement>(id);
const world = document.querySelector<HTMLCanvasElement>('.world')!;
const camera = el('camera');
const aperture = el('aperture');
const modal = el<HTMLDialogElement>('modal');
const dialogBody = el('dialog-body');
const sound = new Sound();

type Stage = 'loading' | 'ready' | 'active' | 'print' | 'result';
type Desk = Pick<Bootstrap, 'edition' | 'archive' | 'signedIn' | 'identity' | 'subreddit' | 'streak' | 'standing' | 'run' | 'threadUrl' | 'custom' | 'author'> & Partial<Pick<Bootstrap, 'frontPage'>>;
type SavedRoll = { run: Run; standing?: Score; streak?: number };
type SnapCandidate = { exposure: Exposure; paper: HTMLCanvasElement; result: ShotResult };

const maxFrames = 3;
let stage: Stage = 'loading';
let desk: Desk;
let deck: Edition;
let art: Art;
let mode: Mode;
let bonusLevel: BonusLevel | undefined;
let run: Run | undefined;
let standing: Score | undefined;
let shots: Exposure[] = [];
let prints: HTMLCanvasElement[] = [];
let bestFrame: SnapCandidate | undefined;
let commands: Command[] = [];
let lastFrame: Camera;
let assignment: Assignment;
let advanceCamera: ReturnType<typeof createCamera>;
let animation: number | undefined;
let lesson = false;
let tick = 0;
let aim = 0;
let aimY = 0;
let flash = false;
let zoom = false;
let framesLeft = maxFrames;
let cooldownUntil = 0;
let toastUntil = 0;
let offscreenSince: number | undefined;
let previousTime = 0;
let carry = 0;
const heldKeys = new Set<string>();
let drag: { id: number; x: number; y: number; aimX: number; aimY: number } | undefined;
let favorite = 0;
let blocked = false;
let saving: Promise<void> | undefined;
let retryTimer: number | undefined;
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
const issueName = () => bonusLevel ? 'BONUS LEVEL' : mode === 'custom'
  ? `CUSTOM · u/${desk?.author ?? 'Reporter'}`
  : 'ED. ' + String(deck.number).padStart(2, '0') + ' · ' + deck.day.slice(5).replace('-', '/');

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
    hidden('burst-toast', true);
    hidden('keep-frame', true);
  }
  button('start').disabled = stage === 'loading';
  button('archive-top').disabled = stage === 'loading';
  button('levels').disabled = stage === 'loading';
  for (const id of ['flash', 'zoom', 'pause', 'shutter']) button(id).disabled = stage !== 'active';
  if (lesson) button('flash').disabled = button('zoom').disabled = true;
  button('film').disabled = !prints.length;
  refreshControls();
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
  button('flash').classList.toggle('dial-need', stage === 'active' && !lesson && assignment?.twist === 'dim' && !flash);
  button('flash').classList.toggle('dial-warn', stage === 'active' && !lesson && assignment?.twist === 'shy' && flash);
  button('mute').setAttribute('aria-pressed', String(sound.muted));
  button('mute').setAttribute('aria-label', sound.muted ? 'Unmute audio' : 'Mute audio');
  button('zoom').setAttribute('aria-pressed', String(zoom));
  button('zoom').setAttribute('aria-label', zoom ? 'Switch to 1× wide lens' : 'Switch to 2× telephoto zoom');
  button('zoom').classList.toggle('dial-need', stage === 'active' && !lesson && !!assignment?.zoom && !zoom);
}

function filmStrip() {
  const total = deck?.shots.length ?? 3;
  const strip = el('mini-slots');
  strip.replaceChildren();
  for (let i = 0; i < total; i++) {
    if (prints[i]) strip.append(copyPhoto(prints[i]));
    else {
      const slot = document.createElement('span');
      slot.textContent = String(i + 1).padStart(2, '0');
      strip.append(slot);
    }
  }
  set('film-count', prints.length + ' of ' + total);
}

function resetControls() {
  commands = [];
  bestFrame = undefined;
  tick = 0;
  aim = 0;
  aimY = 0;
  flash = false;
  zoom = false;
  framesLeft = maxFrames;
  cooldownUntil = 0;
  toastUntil = 0;
  offscreenSince = undefined;
  heldKeys.clear();
  drag = undefined;
  previousTime = 0;
  carry = 0;
  hidden('burst-toast', true);
  hidden('keep-frame', true);
  set('burst-left', lesson ? 'PRACTICE' : framesLeft + ' FRAMES');
  refreshControls();
}

function render() {
  const frame = advanceCamera(tick, commands);
  const wasLocked = lastFrame?.lock ?? false;
  paint(world, art, deck, assignment, frame, true);
  lastFrame = frame;
  camera.dataset.tick = String(frame.tick);
  camera.dataset.pan = String(frame.pan);
  camera.dataset.panY = String(frame.panY);
  camera.dataset.zoom = String(frame.zoom);
  camera.dataset.locked = String(frame.lock);
  const remainder = Math.max(0, (assignment.duration - frame.tick) / fps);
  set('timer', lesson ? 'Untimed' : '0:' + remainder.toFixed(1).padStart(4, '0'));
  el('timer').classList.toggle('urgent', remainder <= 3);

  hidden('lock-label', stage !== 'active' || !frame.lock);
  hidden('timing-track', lesson);
  if (stage === 'active' && frame.lock) {
    const window = assignment.windows.find(([lo, hi]) => frame.tick >= lo && frame.tick < hi)!;
    const phase = (frame.tick - window[0]) / (window[1] - window[0]);
    el('timing-needle').style.left = (phase * 100) + '%';
    set('lock-text', lesson ? 'Shoot now' : Math.abs(phase - .5) <= .10 ? 'Peak moment' : 'Focus locked');
  }
  if (stage === 'active' && frame.lock && !wasLocked) {
    sound.play('lock');
    set('announcement', 'Focus locked');
  }
  set('lens-label', frame.zoom ? '2× TELE' : '1× WIDE');

  const x = targetX(frame), y = targetY(frame);
  const edge = x < 0 ? '←' : x > width ? '→' : y < 0 ? '↑' : y > height ? '↓' : '';
  offscreenSince = edge ? offscreenSince ?? frame.tick : undefined;
  const cue = frame.lock ? '' :
    assignment.twist === 'dim' && !frame.flash ? 'Low light · Arm flash' :
    assignment.twist === 'shy' && frame.flash ? 'Camera-shy · Turn flash off' :
    assignment.zoom && !frame.zoom ? 'Small clue · Switch to 2× zoom' :
    offscreenSince !== undefined && frame.tick - offscreenSince >= 3 * fps ? edge : '';
  set('cue', cue);
  hidden('cue', stage !== 'active' || !cue);
  if (toastUntil && frame.tick > toastUntil) {
    toastUntil = 0;
    hidden('burst-toast', true);
  }
}

function ready() {
  lesson = false;
  button('advance').onclick = nextAssignment;
  resetControls();
  filmStrip();
  const index = shots.length;
  assignment = deck.shots[index];
  advanceCamera = createCamera(assignment);
  hidden('lesson', index !== 0 || !!run || !!bonusLevel);
  hidden('finish-lesson', true);
  const total = deck.shots.length;
  set('shot-number', 'Assignment 0' + (index + 1) + ' / 0' + total);
  set('assignment', gags[assignment.gag].target);
  set('venue', venues[deck.venue]);
  const ruleKey: LensRule = mode === 'custom' && desk?.custom ? desk.custom.lens : deck.bonusLens;
  const rule = lensRuleInfo[ruleKey];
  const baseLabel = mode === 'custom' ? `Staged by u/${desk?.author ?? 'Reporter'}` : mode === 'archive' ? 'Archive practice' : mode === 'practice' ? 'Unranked practice' : 'Today’s roll';
  set('mode-label', bonusLevel ? 'Bonus level · Unranked' : `${baseLabel} · ★ ${rule.label}`);
  set('ready-title', bonusLevel?.title ?? (assignment.zoom ? 'Tight close-up' : assignment.twist === 'dim' ? 'After dark' : 'On assignment'));
  set('ready-instructions', bonusLevel?.tip ?? (assignment.twist === 'dim'
    ? 'Dark venue! Tap Flash [F] first, follow the arrow to frame the suspect, and shoot on green.'
    : assignment.zoom && assignment.twist === 'shy'
      ? 'Far & camera-shy! Turn 2× Zoom [Z] ON, keep Flash [F] OFF, and shoot on green.'
      : assignment.zoom
        ? 'Small clue! Turn 2× Zoom [Z] ON, drag suspect into the box, and shoot on green.'
        : 'Follow the arrow, center the box on the suspect, and shoot (Space / Shutter) on green.'));
  set('start', bonusLevel ? 'Start level' : index === 0 ? 'Start roll' : 'Open shutter');
  mark('ready');
  render();
  button('start').focus({ preventScroll: true });
}

function startLesson() {
  lesson = true;
  resetControls();
  assignment = { ...deck.shots[0], center: 310, centerAlt: 310, yOffset: -20, twist: 'clear', zoom: false, duration: Infinity, windows: [[0, Infinity], [Infinity, Infinity]] };
  advanceCamera = createCamera(assignment);
  set('shot-number', 'Practice exposure');
  set('assignment', 'Frame the clue and shoot');
  sound.unlock();
  mark('active');
  render();
  button('shutter').focus({ preventScroll: true });
}

async function prepare(day: string, newMode: Mode, previous?: Run, level?: BonusLevel) {
  mark('loading');
  blocked = true;
  set('start', 'Loading viewfinder…');
  hidden('lesson', true);
  try {
    const next = level ? bonusEdition(level) : edition(day);
    const count = Math.min(next.shots.length, (previous?.shots.length ?? 0) + 1);
    const loaded = await loadArt(next, Array.from({ length: count }, (_, index) => index));
    mode = newMode;
    bonusLevel = level;
    deck = next;
    art = loaded;
    run = previous;
    standing = newMode === 'official' ? desk.standing : undefined;
    saveMessage = '';
    acknowledged = !!previous?.result;
    shots = previous?.shots.slice() ?? [];
    prints = shots.map((shot, i) => reprint(deck, i, shot, art));
    set('issue', issueName());
    if (shots.length === deck.shots.length) showResult();
    else ready();
  } catch (error) {
    mark('ready');
    set('ready-title', 'Viewfinder unavailable');
    set('ready-instructions', errorMessage(error));
    set('start', 'Retry loading');
    button('start').onclick = () => { button('start').onclick = null; void prepare(day, newMode, previous, level); };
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

function panTo(xValue: number, yValue = aimY) {
  const nextX = clamp(Math.round(xValue), -1000, 1000);
  const nextY = clamp(Math.round(yValue), -280, 280);
  if (nextX !== aim) { aim = nextX; control('pan', aim); }
  if (nextY !== aimY) { aimY = nextY; control('panY', aimY); }
}

function releasePan() {
  heldKeys.clear();
  if (stage === 'active') panTo(lastFrame.pan, lastFrame.panY);
}

function toggleFlash() {
  if (stage !== 'active' || modal.open || lesson) return;
  meaningful();
  flash = !flash;
  control('flash', Number(flash));
  sound.play('wind');
  refreshControls();
}

function toggleZoom() {
  if (stage !== 'active' || modal.open || lesson) return;
  meaningful();
  zoom = !zoom;
  control('zoom', Number(zoom));
  sound.play('zoom');
  refreshControls();
}

function shortBurstNote(result: ShotResult) {
  switch (result.reason) {
    case 'tell': return 'Sneak peek! Wait a beat for the grab';
    case 'early': return 'Too early — watch for the "!" tell';
    case 'blocked': return 'Photobombed! Shoot the clear gap';
    case 'dim': return 'Too dark! Arm Flash (F)';
    case 'shy': return 'Suspect ducked! Disarm Flash (F)';
    case 'zoom': return 'Too wide! Tap 2× Zoom (Z)';
    case 'focus': return 'Center on the suspect until green lock';
    case 'caught': return 'Try again at peak';
    default: return 'Missed!';
  }
}

async function prepareCustom(spec: CustomScoop) {
  mark('loading');
  blocked = true;
  set('start', 'Loading staged scoop…');
  hidden('lesson', true);
  try {
    const next = customEdition(spec);
    const loaded = await loadArt(next, [0]);
    mode = 'custom';
    deck = next;
    art = loaded;
    run = undefined;
    standing = undefined;
    saveMessage = '';
    acknowledged = false;
    shots = [];
    prints = [];
    set('issue', issueName());
    ready();
  } catch (error) {
    mark('ready');
    set('ready-title', 'Scoop unavailable');
    set('ready-instructions', errorMessage(error));
  } finally {
    blocked = false;
  }
}

function finalizeAssignment(best: SnapCandidate, timeout: boolean) {
  shots.push(best.exposure);
  prints.push(best.paper);
  mark('print');
  sound.play(timeout ? 'print' : best.result.reason === 'caught' ? 'scoop' : 'print');
  el('developing').replaceChildren(copyPhoto(best.paper));
  set('print-caption', best.result.score + ' PTS · ' + caption(assignment, best.result));
  if (shots.length < deck.shots.length) void loadArt(deck, shots.length).catch(() => undefined);
  set('advance', shots.length === deck.shots.length ? 'See contact sheet →' : 'Next assignment →');
  filmStrip();
  button('advance').focus({ preventScroll: true });
  if (mode === 'official' && run) {
    run = { ...run, shots: shots.slice() };
    writeLocal(dayKey(run.day), run);
    writeLocal(deskKey, { ...desk, run });
    void save();
  }
}

function take(timeout = false) {
  if (stage !== 'active' || modal.open || document.hidden) return;
  if (!timeout && !lesson && tick < cooldownUntil) return;
  if (timeout && bestFrame) {
    finalizeAssignment(bestFrame, true);
    return;
  }

  const exposure: Exposure = {
    tick: lastFrame.tick,
    commands: commands.filter(([t]) => t <= lastFrame.tick),
    ...(timeout && { timeout: true }),
  };

  paint(world, art, deck, assignment, lastFrame);
  const paper = copyPhoto(world);

  const bloom = camera.querySelector('.shutter-bloom')!;
  bloom.classList.remove('fired');
  void (bloom as HTMLElement).offsetHeight;
  if (!timeout) bloom.classList.add('fired');

  if (lesson) {
    mark('print');
    sound.play('shutter');
    el('developing').replaceChildren(copyPhoto(paper));
    const dx = lastFrame.target - lastFrame.pan;
    const dy = lastFrame.targetY - lastFrame.panY;
    const caught = lastFrame.lock;
    set('print-caption', caught ? 'Sharp shot! On the daily roll, shoot when the timing needle crosses the center.' :
      Math.hypot(dx, dy) > 132 ? 'The clue is ' + (Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'higher' : 'lower')) + ' of center. Drag it into the box.' :
        'Almost locked. Hold steady until the box turns green.');
    set('advance', caught ? 'Back to today’s roll' : 'Try the practice shot again');
    hidden('finish-lesson', caught);
    button('advance').onclick = caught ? ready : startLesson;
    button('advance').focus({ preventScroll: true });
    return;
  }

  const result = evaluate(assignment, exposure);
  if (!bestFrame || result.score > bestFrame.result.score) bestFrame = { exposure, paper, result };
  framesLeft--;
  cooldownUntil = tick + 12;
  set('burst-left', framesLeft + (framesLeft === 1 ? ' FRAME' : ' FRAMES'));

  if (timeout || result.score === 100 || framesLeft <= 0) {
    finalizeAssignment(bestFrame, timeout);
    return;
  }

  sound.play('shutter');
  set('burst-toast', shortBurstNote(result) + ' · ' + framesLeft + ' left');
  hidden('burst-toast', false);
  toastUntil = tick + 135;
  set('keep-frame', 'Keep best · ' + bestFrame.result.score + ' pts');
  hidden('keep-frame', false);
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
      const transient = error instanceof TypeError || (error instanceof RequestError && error.status >= 500);
      if (transient && retryTimer === undefined) {
        retryTimer = window.setTimeout(() => {
          retryTimer = undefined;
          if (!document.hidden && desk?.identity) void save();
        }, 1_400);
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
  hidden('publish', !!bonusLevel);
  hidden('next-level', !bonusLevel || bonusLevel === bonusLevels.at(-1));
  set('practice', bonusLevel ? 'Retry level' : 'Practice');
  hidden('browse-scoops', !(mode === 'official' && run?.share && (desk?.threadUrl || isLocal())));
  hidden('stage-scoop', !(desk?.signedIn && (mode === 'official' || mode === 'practice' || mode === 'custom')));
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
  const maxScore = deck.shots.length * 100;
  const total = shots.reduce((score, shot, i) => score + evaluate(deck.shots[i], shot).score, 0);
  const scaled = maxScore === 300 ? total : total * 3;
  const ruleKey: LensRule = bonusLevel?.scoop.lens ?? (mode === 'custom' && desk?.custom ? desk.custom.lens : deck.bonusLens);
  const lensStatus = evaluateLensRule(ruleKey, deck, shots);
  set('result-mode', bonusLevel?.title ?? (mode === 'custom' ? `Custom Scoop · u/${desk?.author ?? 'Reporter'}` : mode === 'official' ? 'The evening edition' : mode === 'archive' ? 'Archive practice' : 'Unranked practice'));
  set('result-score', String(total));
  set('result-max', '/' + maxScore);
  set('grade', grade(scaled));
  hidden('lens-badge', !!bonusLevel && ruleKey === 'any');
  el('lens-badge').classList.toggle('earned', lensStatus.earned);
  set('lens-badge', lensStatus.earned
    ? `★ Lens Objective Earned: ${lensStatus.label} (${lensStatus.desc})`
    : `Lens Objective: ${lensStatus.label} — ${lensStatus.desc}`);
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

function openLevels() {
  if (!desk) return;
  const area = openDialog('Bonus levels');
  dialogueText(area, 'Ten one-shot assignments. Play in any order and keep your best frame.');
  for (const [index, level] of bonusLevels.entries()) {
    const row = document.createElement('div');
    row.className = 'dialog-row';
    const play = dialogAction(row, `${index + 1}. ${level.title}`, () => {
      modal.close();
      void prepare(desk.edition.day, 'practice', undefined, level);
    });
    play.className = 'text-button';
    area.append(row);
  }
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

async function browseScoops() {
  const area = openDialog(`Edition ${deck.number} scoops · ${deck.day}`);
  const loading = dialogueText(area, 'Loading today’s filed scoops…');
  try {
    const data = await request<ScoopsResponse>('scoops?day=' + encodeURIComponent(deck.day));
    loading.remove();
    if (!data.scoops.length) {
      dialogueText(area, `No scoops filed yet for Edition ${data.edition}. Publish yours above to start today’s voting!`);
    } else {
      dialogueText(area, 'Tap any scoop to jump straight to its Reddit comment and upvote — top-voted photo wins tomorrow’s Front Page!');
      for (const s of data.scoops) {
        const row = document.createElement('div');
        row.className = 'dialog-row scoop-row';
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = s.headline;
        const meta = document.createElement('div');
        meta.textContent = `u/${s.username} · Shot ${s.shot + 1} (${s.score}/100) · ${s.votes} vote${s.votes === 1 ? '' : 's'}`;
        info.append(title, meta);

        const open = document.createElement('a');
        open.className = 'text-button';
        open.textContent = 'Upvote on comment →';
        open.href = s.url;
        if (isLocal()) {
          open.target = '_blank';
          open.rel = 'noreferrer';
        } else {
          open.onclick = (event) => {
            event.preventDefault();
            const url = new URL(s.url, 'https://www.reddit.com');
            if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
          };
        }
        row.append(info, open);
        area.append(row);
      }
    }
    const fallbackUrl = data.threadUrl ?? desk?.threadUrl;
    if (fallbackUrl) {
      const thread = document.createElement('a');
      thread.className = 'text-button';
      thread.textContent = 'Open hub thread';
      thread.href = fallbackUrl;
      if (isLocal()) {
        thread.target = '_blank';
        thread.rel = 'noreferrer';
      } else {
        thread.onclick = (event) => {
          event.preventDefault();
          const url = new URL(fallbackUrl, 'https://www.reddit.com');
          if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
        };
      }
      area.append(thread);
    }
  } catch (error) {
    loading.textContent = errorMessage(error);
  }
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

async function stageScoop() {
  const area = openDialog('Stage a 1-Shot Scoop Challenge');
  dialogueText(area, 'Pick a venue, suspect gag, and lens rule to post a playable 1-shot challenge without touching today’s Front Page hub.');
  const field = (labelText: string, items: string[], initial = 0) => {
    const lbl = document.createElement('label');
    lbl.className = 'headline-field';
    lbl.textContent = labelText;
    const sel = document.createElement('select');
    items.forEach((text, i) => sel.add(new Option(text, String(i))));
    sel.selectedIndex = initial;
    lbl.append(sel);
    return { lbl, sel };
  };
  const vField = field('Venue', [...venues], deck.venue);
  const gField = field('Suspect Gag', gags.map((g) => g.headline + ' · ' + g.target), deck.shots[favorite]?.gag ?? 0);
  const lField = document.createElement('label');
  lField.className = 'headline-field';
  lField.textContent = 'Lens Rule';
  const lSel = document.createElement('select');
  (['telephoto', 'stealth', 'quick-snap', 'any'] as LensRule[]).forEach((k) => {
    lSel.add(new Option(`${lensRuleInfo[k].label} — ${lensRuleInfo[k].desc}`, k));
  });
  lField.append(lSel);
  const status = dialogueText(area, '');
  status.className = 'small';
  area.append(vField.lbl, gField.lbl, lField);
  const submit = dialogAction(area, 'Publish Challenge Post', async () => {
    submit.disabled = true;
    status.textContent = 'Posting challenge…';
    try {
      const spec = parseCustomScoop({
        venue: Number(vField.sel.value),
        gag: Number(gField.sel.value),
        lens: lSel.value as LensRule,
      });
      if (!spec) throw new Error('Invalid scoop setup.');
      const res = await request<Published>('custom', spec);
      status.replaceChildren();
      const link = document.createElement('a');
      link.className = 'text-button';
      link.textContent = 'Challenge posted! Open staged post →';
      link.href = res.url;
      if (isLocal()) {
        link.target = '_blank';
        link.rel = 'noreferrer';
      } else {
        link.onclick = (event) => {
          event.preventDefault();
          const url = new URL(res.url, 'https://www.reddit.com');
          if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
        };
      }
      status.append(link);
    } catch (error) {
      status.textContent = errorMessage(error);
      submit.disabled = false;
    }
  });
}

async function nextAssignment() {
  sound.unlock();
  if (shots.length === deck.shots.length) {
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
button('keep-frame').onclick = () => {
  if (stage === 'active' && bestFrame) finalizeAssignment(bestFrame, false);
};
button('flash').onclick = toggleFlash;
button('zoom').onclick = toggleZoom;
button('mute').onclick = () => { sound.setMuted(!sound.muted); refreshControls(); };
button('pause').onclick = pause;
button('film').onclick = () => showFilm();
button('inspect-favorite').onclick = () => showFilm(true);
button('archive-top').onclick = archive;
button('levels').onclick = openLevels;
button('practice').onclick = () => void prepare(desk.edition.day, 'practice', undefined, bonusLevel);
button('next-level').onclick = () => {
  if (!bonusLevel) return;
  const next = bonusLevels[bonusLevels.indexOf(bonusLevel) + 1];
  if (next) void prepare(desk.edition.day, 'practice', undefined, next);
};
button('board').onclick = () => void leaderboard();
button('publish').onclick = () => void publish();
button('browse-scoops').onclick = () => void browseScoops();
button('stage-scoop').onclick = () => void stageScoop();
button('join').onclick = () => void join();
button('close-dialog').onclick = () => { sound.unlock(); modal.close(); };
modal.addEventListener('close', syncAnimation);

aperture.addEventListener('pointerdown', (e) => {
  if (stage !== 'active' || (e.target as HTMLElement).closest('button') || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  meaningful();
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, aimX: lastFrame.pan, aimY: lastFrame.panY };
  aperture.setPointerCapture(e.pointerId);
});
aperture.addEventListener('pointermove', (e) => {
  if (drag?.id !== e.pointerId) return;
  const rect = world.getBoundingClientRect();
  const sensitivity = 1263 / (zoom ? 1.52 : 1);
  const dx = (e.clientX - drag.x) / rect.width;
  const dy = (e.clientY - drag.y) / rect.height;
  panTo(drag.aimX - dx * sensitivity, drag.aimY - dy * sensitivity * 0.72);
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) aperture.addEventListener(name, (e) => {
  if (drag?.id === (e as PointerEvent).pointerId) drag = undefined;
});

function syncKeyboardPan() {
  if (stage !== 'active') return;
  const left = heldKeys.has('ArrowLeft') || heldKeys.has('KeyA');
  const right = heldKeys.has('ArrowRight') || heldKeys.has('KeyD');
  const up = heldKeys.has('ArrowUp') || heldKeys.has('KeyW');
  const down = heldKeys.has('ArrowDown') || heldKeys.has('KeyS');
  const targetAimX = left === right ? lastFrame.pan : left ? -1000 : 1000;
  const targetAimY = up === down ? lastFrame.panY : up ? -280 : 280;
  panTo(targetAimX, targetAimY);
}

document.addEventListener('keydown', (e) => {
  if (stage !== 'active' || modal.open || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space' && (!(e.target instanceof HTMLButtonElement) || e.target === button('shutter'))) {
    e.preventDefault();
    if (!e.repeat) { meaningful(); take(); }
  } else if (e.code === 'KeyF') {
    if (!e.repeat) toggleFlash();
  } else if (e.code === 'KeyZ' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
    if (!e.repeat) toggleZoom();
  } else if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'].includes(e.code)) {
    e.preventDefault();
    if (e.repeat) return;
    meaningful();
    heldKeys.add(e.code);
    syncKeyboardPan();
  } else if (e.code === 'Escape') pause();
});
document.addEventListener('keyup', (e) => {
  if (heldKeys.delete(e.code)) syncKeyboardPan();
});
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
    if (desk.custom) {
      await prepareCustom(desk.custom);
      return;
    }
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
