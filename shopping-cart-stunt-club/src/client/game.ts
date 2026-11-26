import { navigateTo, showForm } from '@devvit/web/client';
import { dayAt, demoDay, edition, parseCustom, reference } from '../shared/course.ts';
import { approachTicks, cargoInfo, cargos, cherryPosition, create, fps, geometry, replay, step,
  type Cargo, type Course, type Event, type Lean, type Result, type Stunt } from '../shared/physics.ts';
import type { Bootstrap, Challenge, Edition, Finish, Ghost, Heat, Receipt, Roll, ScoreRow, Start, Standing, Trial } from '../shared/contracts.ts';
import { el, errorMessage, isLocal, loadDesk, readLocal, request, RequestError, writeLocal } from './api.ts';
import { loadArt, paint, windLabel } from './scene.ts';
import { Sound } from './sound.ts';

type Mode = 'ranked' | 'practice' | 'archive' | 'custom' | 'test';
type Stage = 'loading' | 'ready' | 'starting' | 'active' | 'result';
type Pending = { day: string; id: string; events: Event[]; tick: number };

const canvas = document.querySelector<HTMLCanvasElement>('.world')!;
const stage = el('stage');
const dialog = el<HTMLDialogElement>('dialog');
const area = el('dialog-content');
const sound = new Sound();
const button = (id: string) => el<HTMLButtonElement>(id);
const set = (id: string, text: string) => { el(id).textContent = text; };
const hide = (id: string, hidden: boolean) => { el(id).hidden = hidden; };
const reducesMotion = matchMedia('(prefers-reduced-motion: reduce)');
const keys = new Map<string, Lean>();
const held = new Map<number, Lean>();
const localDay = isLocal() ? demoDay : dayAt();

let desk: Bootstrap;
let art: Awaited<ReturnType<typeof loadArt>>;
let activeEdition: Edition;
let course: Course;
let rival: Challenge | undefined;
let setup: ReturnType<typeof geometry>;
let mode: Mode;
let view: Stage = 'loading';
let stunt: Stunt;
let events: Event[] = [];
let ghosts: Ghost[] = [];
let heat: Heat[] = [];
let official: Roll | undefined;
let finished: Result | undefined;
let standing: Standing | undefined;
let saveError = '';
let share: Receipt | undefined;
let posting = false;
let joined = false;
let lastTime = 0;
let animation: number | undefined;
let progress = 0;
let slowAt = 0;
let inSlowMotion = false;
let pulse: Lean = 0;
let hint = !readLocal<boolean>('lean-hint');
let testDrive: { course: Course; trial: Trial; score: number } | undefined;
let editorCourse: Course | undefined;
let flushInFlight: Promise<boolean> | undefined;
let retryTimer: number | undefined;

function dataKey() { return 'pending:' + (desk?.identity || 'guest'); }

function summary() {
  if (mode === 'ranked') return 'Day ' + activeEdition.number + ' · ' + desk.remaining + (desk.remaining === 1 ? ' ranked attempt left' : ' ranked attempts left');
  if (mode === 'archive') return 'Archive · Day ' + activeEdition.number + ' · Unranked';
  if (mode === 'custom') return desk.author ? 'Custom stunt by u/' + desk.author + ' · Unranked' : 'Custom stunt · Unranked';
  return mode === 'test' ? 'Creator test drive · Unranked' : 'Practice · Unranked';
}

function setStage(value: Stage) {
  view = value;
  syncAnimation();
  stage.dataset.state = value;
  hide('run', value === 'result');
  hide('result', value !== 'result');
  button('pause').disabled = value !== 'active';
  for (const side of ['left', 'right']) button(side).disabled = value === 'loading' || value === 'result';
  button('archive').disabled = value === 'loading' || value === 'starting';
  stage.classList.toggle('tap-hint', hint && value === 'ready');
}

const demoDrivers = ['Rita Roll', 'Crate Eddie', 'Mina Wheels'];
let demoCache: { key: string; ghosts: Ghost[] } | undefined;

function samples(deck: Course, actual: Ghost[]) {
  const needed = 3 - actual.length;
  if (needed <= 0) return actual.slice(0, 4);
  const key = [deck.v, deck.cargo, deck.ramp, deck.wind, deck.seed, deck.offset, deck.bank].join('/');
  if (demoCache?.key !== key) demoCache = { key, ghosts: [] };
  const demos = demoCache.ghosts;
  while (demos.length < needed) {
    const i = demos.length;
    const trace: Event[] = i === 0 ? reference(deck) ?? [] :
      i === 1 ? [[74, 1], [96, 0]] : [[88, -1], [104, 0]];
    demos.push({ name: demoDrivers[i], actor: 'demo-' + i, demo: true, poses: replay(deck, trace, true).poses });
  }
  return [...actual, ...demos.slice(0, needed)];
}

function lean(): Lean {
  let side = false;
  let other = false;
  for (const value of [...held.values(), ...keys.values()]) {
    if (value < 0) side = true;
    if (value > 0) other = true;
  }
  return side === other ? 0 : side ? -1 : 1;
}

function updatePad() {
  const input = lean();
  button('left').setAttribute('aria-pressed', String(input === -1));
  button('right').setAttribute('aria-pressed', String(input === 1));
}

function neutral() {
  keys.clear();
  held.clear();
  updatePad();
}

function render() {
  paint(canvas, art, course, stunt, setup, stunt.tick ? ghosts : [], heat, reducesMotion.matches);
  stage.dataset.tick = String(stunt.tick);
  stage.dataset.angle = String(stunt.angle);
  stage.dataset.lean = String(stunt.lean);
  stage.dataset.boost = String(stunt.boost);
  stage.dataset.cherry = stunt.cherryState;
  const stars = el('stars').children;
  stars[0].classList.toggle('candidate', !!stunt.landed);
  stars[1].classList.toggle('candidate', !!stunt.landed && !stunt.escaped && stunt.condition >= .65);
  stars[2].classList.toggle('candidate', !!stunt.result && stunt.result.stars === 3);
}

function ready(deck: Edition, newMode: Mode, customCourse?: Course) {
  activeEdition = deck;
  mode = newMode;
  course = customCourse ?? deck.course;
  setup = geometry(course);
  stunt = create(course);
  events = [];
  official = undefined;
  finished = undefined;
  standing = undefined;
  share = undefined;
  saveError = '';
  pulse = 0;
  inSlowMotion = false;
  slowAt = 0;
  lastTime = 0;
  progress = 0;
  neutral();
  const real = mode === 'ranked' || (mode === 'practice' && deck.day === desk.edition.day) ? desk.ghosts : [];
  rival = mode === 'custom' ? desk.challenge :
    mode === 'archive' && deck.day === dayAt(-1, desk.edition.day) ? desk.yesterday : undefined;
  ghosts = rival ? [rival.ghost] : real;
  heat = real.length || mode === 'ranked' ? desk.heat : [];
  const shownDate = deck.day.slice(5).replace('-', '/');
  set('day-tag', mode === 'custom' || mode === 'test' ? 'CUSTOM STUNT' : 'DAY ' + deck.number + ' · ' + shownDate);
  set('goal', cargoInfo[course.cargo].goal);
  set('wind', windLabel(course));
  hide('ghost-lab', true);
  set('pad-title', 'Launch cart');
  set('pad-sub', 'Press either side');
  set('cue', rival ? 'Race u/' + rival.ghost.name + ' · Target ' + rival.score.toLocaleString() :
    course.bank ? 'Third star · Bank ' + (course.bank < 0 ? 'left' : 'right') + ' in the air. ' + cargoInfo[course.cargo].bonus + '.' :
    'Hold to tilt. Release to level out. ' + cargoInfo[course.cargo].bonus + ' for ★★★.');
  set('run-meta', summary());
  setStage('ready');
  render();
}

function open(title: string) {
  neutral();
  lastTime = 0;
  set('dialog-title', title);
  area.replaceChildren();
  if (!dialog.open) dialog.showModal();
  syncAnimation();
  return area;
}

function paragraph(parent: HTMLElement, content: string) {
  const node = document.createElement('p');
  node.textContent = content;
  parent.append(node);
  return node;
}

function action(parent: HTMLElement, label: string, callback: () => void, kind = 'red') {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'button ' + kind;
  node.textContent = label;
  node.onclick = callback;
  parent.append(node);
  return node;
}

function pause() {
  if (view !== 'active' || dialog.open) return;
  const root = open('Stunt paused');
  sound.suspend();
  paragraph(root, 'Return to the runway when you’re ready.');
  action(root, 'Resume stunt', () => { sound.unlock(); dialog.close(); });
}

async function launch(first: Lean) {
  if (view !== 'ready' || dialog.open) return;
  pulse = first;
  sound.unlock();
  if (hint) { writeLocal('lean-hint', true); hint = false; }
  setStage('starting');
  if (mode === 'ranked') {
    set('cue', 'Checking your next attempt…');
    try {
      if (!await flush()) throw new Error('Your previous run is queued. Reconnect to rank the next jump.');
      const start = await request<Start>('start', {});
      desk.remaining = start.remaining;
      desk.ghosts = start.ghosts;
      desk.heat = start.heat;
      if (start.edition.day !== activeEdition.day) {
        desk.edition = start.edition;
        ready(start.edition, 'ranked');
        pulse = first;
      }
      official = start.roll;
      mode = official ? 'ranked' : 'practice';
      ghosts = start.ghosts;
      if (start.heat.length) heat = start.heat;
    } catch (error) {
      setStage('ready');
      set('cue', 'Ready when you reconnect.');
      const root = open('Daily jump unavailable');
      paragraph(root, errorMessage(error));
      action(root, 'Try practice', () => { dialog.close(); ready(activeEdition, 'practice'); });
      return;
    }
  }
  if (!rival) ghosts = samples(course, ghosts);
  set('ghost-lab', mode === 'ranked' && desk.heat.length ? 'Demo drivers labeled' : 'Demo traffic');
  hide('ghost-lab', !ghosts.some((ghost) => ghost.demo));
  set('run-meta', summary());
  set('cue', '');
  set('pad-title', 'Hold to lean');
  set('pad-sub', 'A / D or arrows');
  setStage('active');
  lastTime = 0;
}

function persist(payload: Pending) {
  const list = readLocal<Pending[]>(dataKey()) ?? [];
  writeLocal(dataKey(), [...list.filter((row) => row.id !== payload.id), payload]);
}

function flush() {
  if (flushInFlight) return flushInFlight;
  const list = readLocal<Pending[]>(dataKey()) ?? [];
  if (!list.length) return Promise.resolve(true);
  flushInFlight = (async () => {
    for (const item of list) {
      try {
        const saved = await request<Finish>('finish', item);
        desk.best = saved.best;
        desk.streak = saved.streak;
        if (item.day === desk.edition.day) {
          desk.unlocked = true;
          desk.remaining = saved.remaining;
        }
        if (official?.id === saved.roll.id) {
          official = saved.roll;
          finished = saved.roll.result;
          standing = saved.standing;
          saveError = '';
          if (view === 'result') receiptDetails();
        }
      } catch (error) {
        const expired = error instanceof RequestError && error.status === 409 && item.day !== desk.edition.day;
        if (!expired) {
          if (official?.id === item.id && view === 'result') {
            saveError = error instanceof RequestError ? error.message : 'Saved offline. This score retries when you reconnect.';
            receiptDetails();
          }
          const transient = error instanceof TypeError || (error instanceof RequestError && error.status >= 500);
          if (transient && retryTimer === undefined) {
            retryTimer = window.setTimeout(() => {
              retryTimer = undefined;
              if (!document.hidden) void flush();
            }, 1_800);
          }
          return false;
        }
      }
      const remaining = (readLocal<Pending[]>(dataKey()) ?? []).filter((entry) => entry.id !== item.id);
      writeLocal(dataKey(), remaining);
    }
    return true;
  })().finally(() => { flushInFlight = undefined; });
  return flushInFlight;
}

function receiptDetails() {
  if (!finished) return;
  const points = finished.score.toLocaleString();
  set('score', points);
  set('best-label', rival ? 'Rival target' : 'Personal best');
  set('best', rival ? rival.score.toLocaleString() : desk.best ? desk.best.toLocaleString() : '—');
  set('streak', desk.streak + (desk.streak === 1 ? ' day' : ' days'));
  set('percentile', standing ? (standing.count === 1 ? 'First driver' : standing.percentile + '%') : '—');
  set('result-status', saveError || (mode === 'ranked' && !official?.result ? 'Saving your score…' : ''));
  const offeredRetry = mode === 'ranked' && !!official && !official.result && !!saveError;
  const canShare = mode === 'custom' ? desk.signedIn : mode === 'ranked' && (!!official?.result || offeredRetry);
  button('share').disabled = !canShare || posting;
  set('share', offeredRetry ? 'Retry saving score' : share ? 'Open score comment' : mode === 'custom' ? 'Reply to creator' : 'Share to comments');
  const label = mode === 'ranked' && !desk.remaining ? 'Practice again' : mode === 'test' ? 'Back to creator' :
    mode === 'archive' ? 'Replay archive' : 'Try again';
  set('retry', label);
  hide('creator', !!desk.custom);
  button('creator').disabled = !desk.unlocked || !!desk.custom;
}

function landingAdvice(result: Result) {
  if (result.reason === 'perfect') return 'Three stars. Cart, cargo and bonus secured.';
  const tilt = Math.round(stunt.landingTilt * 180 / Math.PI);
  if (result.reason === 'wreck') {
    const correction = stunt.angle > 0 ? 'right' : 'left';
    return 'Landing star missed at ' + tilt + '°. Tap ' + correction + ' before touchdown to level the wheels.';
  }
  if (result.reason === 'outside') {
    const correction = Math.abs(stunt.x - setup.center) + 50 < setup.half ?
      'Release the lean sooner so both wheels settle.' :
      stunt.x > setup.center ? 'Skip the ramp boost to land shorter.' :
        'Tap a lean button at the ramp edge to launch farther.';
    return 'Landing star missed. ' + correction;
  }
  if (result.reason === 'cargo') {
    return 'Cargo star missed. Release the lean sooner for a steadier landing.';
  }
  if (course.bank && !stunt.banked) {
    return 'Bonus star missed. Hold ' + (course.bank < 0 ? 'left' : 'right') + ' in midair until the bank registers.';
  }
  return 'Bonus star missed. ' + cargoInfo[course.cargo].bonus + '.';
}

function end(result: Result) {
  finished = result;
  if (mode === 'test') testDrive = { course, trial: { events: events.slice(), tick: result.tick }, score: result.score };
  set('receipt-ed', summary());
  set('receipt-cargo', cargoInfo[course.cargo].name);
  set('result-title', result.reason === 'wreck' ? 'Wipeout receipt' : 'Stunt receipt');
  set('verdict', landingAdvice(result));
  hide('rival-verdict', !rival);
  if (rival) {
    const gap = result.score - rival.score;
    const driver = 'u/' + rival.ghost.name;
    const margin = Math.abs(gap).toLocaleString() + (Math.abs(gap) === 1 ? ' point' : ' points');
    set('rival-verdict', gap === 0 ? 'You tied ' + driver + '!' : gap > 0 ? 'You beat ' + driver + ' by ' + margin + '!' : margin + ' behind ' + driver + '.');
  }
  const slots = el('result-stars');
  slots.setAttribute('aria-label', result.stars + ' of 3 stars');
  [...slots.children].forEach((slot, i) => slot.classList.toggle('earned', i < result.stars));
  if (result.stars === 3) sound.play('bonus');
  if (result.reason === 'wreck') sound.play('impact');
  setStage('result');
  neutral();
  receiptDetails();
  el('result-title').focus({ preventScroll: true });
  if (mode === 'ranked' && official) {
    persist({ id: official.id, day: official.day, tick: result.tick, events });
    void flush();
  }
}

function syncAnimation() {
  if (view === 'active' && !dialog.open && !document.hidden) {
    animation ??= requestAnimationFrame(simFrame);
  } else {
    if (animation !== undefined) cancelAnimationFrame(animation);
    animation = undefined;
    lastTime = 0;
  }
}

function simFrame(at: number) {
  animation = undefined;
  if (view === 'active' && !dialog.open && !document.hidden) {
    const nowSlow = at < slowAt;
    if (lastTime) progress += Math.min(130, at - lastTime) * (nowSlow ? .48 : 1);
    lastTime = at;
    const slices = Math.floor(progress * fps / 1000);
    if (slices) {
      progress -= slices * 1000 / fps;
      for (let i = 0; i < slices && !stunt.result; i++) {
        const next = lean() || (stunt.tick === 0 ? pulse : 0);
        if (next !== stunt.lean && events.length < 220) events.push([stunt.tick + 1, next]);
        const input = events.length >= 220 ? events.at(-1)![1] : next;
        const before = stunt;
        stunt = step(stunt, course, input, setup);
        if (stunt.tick < approachTicks && stunt.tick % 16 === 0) sound.play('rattle');
        if (course.bank && stunt.flight === 1) set('cue', 'Hold ' + (course.bank < 0 ? 'left ←' : 'right →') + ' to bank');
        if (stunt.banked && !before.banked) {
          set('cue', 'Bank complete · Release to level out');
          sound.play('bonus');
        }
        if (stunt.boost && !before.boost) sound.play('boost');
        if (stunt.vy < 0 && before.vy >= 0 && stunt.flight) sound.play('apex');
        if (stunt.landed && !before.landed) {
          const impact = course.cargo === 'bowl' ? 'splash' : course.cargo === 'eggs' ? 'snap' : 'impact';
          sound.play(impact);
        }
        const nearCherry = course.cargo === 'cake' && stunt.cherryState === 'air' && stunt.vy < 0 &&
          cherryPosition(stunt).y - stunt.cargo.y < 47;
        if (!inSlowMotion && !reducesMotion.matches && ((stunt.landed && !before.landed) || nearCherry)) {
          inSlowMotion = true;
          slowAt = at + 250;
        }
      }
      render();
      if (stunt.result) end(stunt.result);
    }
  }
  syncAnimation();
}

function dateMenu() {
  const root = open('Stunt archive');
  const next = edition(dayAt(1, desk.edition.day));
  paragraph(root, 'Next at 00:00 UTC · ' + cargoInfo[next.course.cargo].name);
  const previous = desk.archive[0];
  if (desk.yesterday && previous) {
    const target = desk.yesterday;
    paragraph(root, 'Yesterday’s leader · u/' + target.ghost.name + ' · ' + target.score.toLocaleString() + ' pts');
    action(root, 'Race yesterday’s leader', () => {
      dialog.close();
      ready(previous, 'archive');
    });
  }
  for (const [index, row] of [desk.edition, ...desk.archive].entries()) {
    const line = document.createElement('div');
    line.className = 'dialog-row';
    const copy = document.createElement('span');
    copy.textContent = index === 0 ? 'Today · ' + cargoInfo[row.course.cargo].name :
      row.day.slice(5) + ' · ' + cargoInfo[row.course.cargo].name;
    line.append(copy);
    const pick = action(line, index ? 'Play ' + row.day.slice(5) : 'Open today', () => {
      dialog.close();
      if (!index && view === 'active' && mode === 'ranked') return;
      ready(row, index ? 'archive' : desk.custom ? 'custom' : desk.signedIn && desk.remaining ? 'ranked' : 'practice',
        index ? undefined : desk.custom);
    }, 'edge');
    pick.className = 'text-button';
    root.append(line);
  }
}

async function scoreboard() {
  const root = open('Daily standings');
  const wait = paragraph(root, 'Loading standings…');
  try {
    let board = await request<ScoreRow[]>('standings');
    wait.remove();
    if (!board.length) {
      paragraph(root, 'Sample standings');
      board = [{ name: 'Rita Roll', score: 3063, rank: 1 }, { name: 'Mina Wheels', score: 2067, rank: 2 }];
    }
    for (const row of board) {
      const line = document.createElement('div');
      const position = document.createElement('span');
      const points = document.createElement('strong');
      position.textContent = row.rank + ' · ' + row.name;
      points.textContent = row.score.toLocaleString();
      line.className = 'dialog-row';
      line.append(position, points);
      root.append(line);
    }
  } catch (error) { wait.textContent = errorMessage(error); }
}

function jumpAgain() {
  sound.unlock();
  if (mode === 'test') { creator(); return; }
  const next = mode === 'ranked' && !desk.remaining ? 'practice' : mode;
  ready(activeEdition, next, next === 'custom' ? desk.custom : undefined);
}

function selectOption(parent: HTMLElement, name: string, options: [string, string][], chosen: string) {
  const label = document.createElement('label');
  const menu = document.createElement('select');
  label.textContent = name;
  for (const [value, caption] of options) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = caption;
    menu.append(option);
  }
  menu.value = chosen;
  label.append(menu);
  parent.append(label);
  return menu;
}

function trajectory(canvas: HTMLCanvasElement, course: Course) {
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffefc6';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const { center, half } = geometry(course);
  const x = (n: number) => 5 + n / (center + half) * 290;
  const y = (n: number) => 63 - n * .145;
  const line = replay(course, reference(course) ?? [], true).poses;
  ctx.strokeStyle = '#ad8157';
  ctx.setLineDash([2, 3]);
  ctx.beginPath();
  ctx.moveTo(5, y(0)); ctx.lineTo(295, y(0)); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#e4b75f';
  ctx.fillRect(x(center - half), y(0) - 2, x(center + half) - x(center - half), 4);
  ctx.strokeStyle = '#9e382a';
  ctx.lineWidth = 2;
  ctx.beginPath();
  line.forEach((pose, i) => i ? ctx.lineTo(x(pose[1]), y(pose[2])) : ctx.moveTo(x(pose[1]), y(pose[2])));
  ctx.stroke();
}

function creator() {
  if (!desk.unlocked || desk.custom) return;
  const root = open('Build a stunt');
  const current = editorCourse ?? desk.edition.course;
  const fields = document.createElement('div');
  fields.className = 'editor-controls';
  root.append(fields);
  const cargo = selectOption(fields, 'Cargo', cargos.map((id) => [id, cargoInfo[id].name]), current.cargo);
  const ramp = selectOption(fields, 'Ramp', ['Low', 'Easy', 'Classic', 'High', 'Steep'].map((name, i) => [String(i), name]), String(current.ramp));
  const wind = selectOption(fields, 'Wind', [['-2', 'Left 2'], ['-1', 'Left 1'], ['0', 'Calm'], ['1', 'Right 1'], ['2', 'Right 2']], String(current.wind));
  const sketch = document.createElement('canvas');
  sketch.className = 'trajectory';
  sketch.width = 300;
  sketch.height = 74;
  sketch.setAttribute('aria-label', 'Reference trajectory and landing pad');
  root.append(sketch);
  const update = () => {
    editorCourse = parseCustom({ cargo: cargo.value as Cargo, ramp: Number(ramp.value), wind: Number(wind.value) });
    if (editorCourse) trajectory(sketch, editorCourse);
  };
  for (const field of [cargo, ramp, wind]) field.onchange = update;
  update();
  const actions = document.createElement('div');
  actions.className = 'dialog-actions';
  action(actions, 'Test drive', () => {
    if (!editorCourse) return;
    dialog.close();
    ready(desk.edition, 'test', editorCourse);
  }, 'edge');
  action(actions, 'Preview post', () => { if (editorCourse) previewCustom(editorCourse); });
  root.append(actions);
}

function previewCustom(pick: Course) {
  const root = open('Preview playable stunt');
  paragraph(root, 'Shopping Cart Stunt Club | ' + cargoInfo[pick.cargo].name + ' · Ramp ' + (pick.ramp + 1) + ' · ' + windLabel(pick));
  const drive = testDrive?.course.seed === pick.seed ? testDrive : undefined;
  paragraph(root, drive ? 'Drivers will race your ghost and try to beat ' + drive.score.toLocaleString() + ' points.' :
    'This course will open for free practice. Test drive it first to include your ghost and score.');
  paragraph(root, 'Author · u/' + desk.driver);
  const confirm = action(root, 'Post playable stunt', () => {
    confirm.disabled = true;
    void request<Receipt>('custom', { ...pick, trial: drive?.trial }).then((saved) => {
      const posted = open('Playable stunt posted');
      paragraph(posted, 'Other drivers will open this exact course.');
      action(posted, 'Open playable stunt', () => safeNavigate(saved.url));
    }).catch((error) => { confirm.disabled = false; paragraph(root, errorMessage(error)); });
  });
}

function safeNavigate(destination: string) {
  if (isLocal()) {
    const url = new URL(destination, location.origin);
    if (url.origin === location.origin) location.assign(url.href);
  } else {
    const url = new URL(destination, 'https://www.reddit.com');
    if (url.origin === 'https://www.reddit.com') navigateTo(url.href);
  }
}

async function shareScore() {
  if (!finished || posting) return;
  const currentRun = stunt;
  const payload = mode === 'custom' && desk.signedIn ? { trial: { events, tick: finished.tick } } :
    mode === 'ranked' && official?.result ? { day: official.day, id: official.id } : undefined;
  if (!payload) return;
  if (share) return safeNavigate(share.url);
  const root = open('Share this stunt?');
  paragraph(root, finished.score.toLocaleString() + ' points · ' + finished.stars + '/3 stars · ' + cargoInfo[course.cargo].name);
  if (mode === 'custom') paragraph(root, 'Reply to this creator’s post with one verified score. Later attempts reopen your original comment.');
  const confirm = action(root, 'Share to comments', () => {
    posting = true; confirm.disabled = true;
    void request<Receipt>('share', payload).then((receipt) => {
      if (stunt === currentRun) {
        share = receipt;
        saveError = 'Your score comment was posted.';
      }
      if (root.contains(confirm)) dialog.close();
    }).catch((error) => {
      paragraph(root, errorMessage(error));
      confirm.disabled = false;
    }).finally(() => { posting = false; receiptDetails(); });
  });
}

async function join() {
  if (joined) return;
  const title = 'Join r/' + desk.subreddit.replace(/^r\//, '') + '?';
  if (!isLocal()) {
    const answer = await showForm({ title, description: 'Get daily jumps in your Reddit feed.', fields: [],
      acceptLabel: 'Join', cancelLabel: 'Cancel' }).catch(() => undefined);
    if (answer?.action === 'SUBMITTED') await joinConfirmed();
  } else {
    const root = open(title);
    paragraph(root, 'Join the local Stunt Club playtest community.');
    action(root, 'Confirm Join', () => { dialog.close(); void joinConfirmed(); });
  }
}

async function joinConfirmed() {
  try { await request('join', {}); joined = true; set('join', 'Joined'); }
  catch (error) { saveError = errorMessage(error); receiptDetails(); }
}

for (const [id, side] of [['left', -1], ['right', 1]] as const) {
  const control = button(id);
  control.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (view !== 'ready' && view !== 'starting' && view !== 'active') return;
    held.set(event.pointerId, side);
    control.setPointerCapture(event.pointerId);
    updatePad();
    if (view === 'ready') void launch(side);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    control.addEventListener(name, (event) => {
      held.delete((event as PointerEvent).pointerId);
      updatePad();
    });
  }
  control.addEventListener('click', (event) => {
    if (event.detail === 0 && view === 'ready') void launch(side);
  });
}

const codeMap: Record<string, Lean> = { ArrowLeft: -1, ArrowRight: 1, KeyA: -1, KeyD: 1 };
document.addEventListener('keydown', (event) => {
  if (dialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'Escape') { pause(); return; }
  const side = codeMap[event.code];
  if (!side || event.repeat || (view !== 'ready' && view !== 'active' && view !== 'starting')) return;
  event.preventDefault();
  keys.set(event.code, side);
  updatePad();
  if (view === 'ready') void launch(side);
});
document.addEventListener('keyup', (event) => {
  keys.delete(event.code);
  updatePad();
});

button('pause').onclick = pause;
button('archive').onclick = dateMenu;
button('mute').onclick = () => {
  sound.setMuted(!sound.muted);
  button('mute').setAttribute('aria-pressed', String(sound.muted));
  button('mute').setAttribute('aria-label', sound.muted ? 'Unmute audio' : 'Mute audio');
};
button('mute').setAttribute('aria-pressed', String(sound.muted));
button('mute').setAttribute('aria-label', sound.muted ? 'Unmute audio' : 'Mute audio');
button('close').onclick = () => { dialog.close(); if (view === 'active') sound.unlock(); };
dialog.addEventListener('close', syncAnimation);
button('retry').onclick = jumpAgain;
button('creator').onclick = creator;
button('leaderboard').onclick = () => void scoreboard();
button('share').onclick = () => {
  if (mode === 'ranked' && !official?.result && saveError) void flush();
  else void shareScore();
};
button('join').onclick = () => void join();
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    neutral();
    sound.suspend();
    pause();
  } else if (desk && navigator.onLine) {
    void flush();
  }
  syncAnimation();
});
window.addEventListener('blur', neutral);
window.addEventListener('online', () => { if (desk) void flush(); });
reducesMotion.addEventListener('change', () => { if (art && stunt && view !== 'result') render(); });

async function init() {
  const [saved, assets] = await Promise.all([loadDesk().catch(() => undefined), loadArt()]);
  art = assets;
  desk = saved ?? { edition: edition(localDay), archive: Array.from({ length: 5 }, (_, i) => edition(dayAt(-i - 1, localDay))),
    identity: '', driver: '', subreddit: 'Stunt Club', signedIn: false, best: 0, streak: 0, remaining: 0,
    unlocked: false, ghosts: [], heat: [] };
  ready(desk.edition, desk.custom ? 'custom' : desk.signedIn && (desk.remaining || desk.active) ? 'ranked' : 'practice', desk.custom);
  if (saved) void flush();
}
setStage('loading');
void init().catch((error) => { set('cue', errorMessage(error)); });
