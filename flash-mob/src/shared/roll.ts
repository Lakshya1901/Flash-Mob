export const venues = ['Monster Wedding Banquet', 'Grand Museum Gala', 'Rooftop Masquerade', 'Midnight Express'] as const;
export const cast = ['Count Vale', 'Ivy the Bride', 'Mr. Crumb', 'Miss Ember', 'Lady Fern', 'Gus the Groom',
  'The Concierge', 'Duchess August', 'Mr. Basil', 'The Society Editor', 'Father Pinot', 'Cousin Kit'] as const;

export const gags = [
  { object: 'bouquet', target: 'Catch the bouquet thief', headline: 'The Bouquet Bandit', verb: 'made off with the bouquet' },
  { object: 'ring', target: 'Catch the ring swap', headline: 'The Ring Switch', verb: 'swapped the wedding ring' },
  { object: 'cake', target: 'Catch the cake swipe', headline: 'A Slice Goes Missing', verb: 'swiped a slice of wedding cake' },
  { object: 'toast', target: 'Catch the punch prankster', headline: 'Trouble at the Punch Bowl', verb: 'dropped a fizzy cube into the punch' },
  { object: 'ribbon', target: 'Catch the chandelier cut', headline: 'A Cut Above', verb: 'snipped the chandelier tassel' },
  { object: 'note', target: 'Catch the secret note pass', headline: 'Sealed With a Secret', verb: 'passed a secret note' },
  { object: 'trophy', target: 'Catch the trophy heist', headline: 'Snatched from the Plinth', verb: 'lifted the gold trophy' },
  { object: 'pet', target: 'Catch the escaping pet', headline: 'Someone Let the Cat Out', verb: 'opened the cat carrier' },
] as const;

const alternateHeadlines = ['Something Borrowed, Bouquet Included', 'One Ring Short', 'Let Them Steal Cake',
  'Punch with a Kick', 'Hanging by a Thread', 'Read It and Creep', 'Off the Pedestal', 'The Great Cat Escape'];

export function scoopHeadlines(shot: Assignment, result: ShotResult) {
  return result.reason === 'caught' ? [gags[shot.gag].headline, alternateHeadlines[shot.gag]] :
    ['The One That Got Away', 'Missing from the Picture'];
}

export const demoDay = '2026-11-25';
const launchDay = '2026-11-01';
export const fps = 60;
const dayMs = 86_400_000;

export function dayAt(offset = 0, date = new Date().toISOString().slice(0, 10)) {
  return new Date(Date.parse(date + 'T00:00:00Z') + offset * dayMs).toISOString().slice(0, 10);
}

export function seed(text: string) {
  let n = 2166136261;
  for (const ch of text) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return n >>> 0;
}

type Twist = 'clear' | 'dim' | 'shy' | 'crossing' | 'waiter';
type Window = readonly [number, number];
export type Assignment = {
  gag: number;
  actor: number;
  company: [number, number, number];
  center: number;
  twist: Twist;
  reverse: boolean;
  duration: number;
  windows: [Window, Window];
};

export function edition(day: string) {
  let state = seed('flash-mob/v1/' + day);
  const random = (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  const demo = day === demoDay;
  const venue = ((Math.round((Date.parse(day) - Date.parse(demoDay)) / dayMs) % venues.length) + venues.length) % venues.length;
  const twists: Twist[] = ['dim', 'shy', 'crossing', 'waiter'];
  const pool = gags.map((_, index) => index);
  const order = [random(pool.length), random(pool.length - 1), random(pool.length - 2)];
  const openings = [[120, 420], [168, 498], [180, 570]];
  const shots = order.map((index, slot): Assignment => {
    const gag = demo ? [0, 3, 1][slot] : pool.splice(index, 1)[0];
    const actor = gag === 0 ? 0 : demo ? [0, 2, 5][slot] : random(cast.length);
    const guests = Array.from({ length: cast.length }, (_, i) => i).filter((i) => i !== actor);
    let company: Assignment['company'] = [guests.splice(random(guests.length), 1)[0],
      guests.splice(random(guests.length), 1)[0], guests.splice(random(guests.length), 1)[0]];
    if (demo) company = [[1, 2, 3], [3, 5, 4], [7, 8, 6]][slot] as Assignment['company'];
    const windows = openings[slot].map((opening, i): Window => {
      const lo = opening + (demo ? 0 : random(13) - 6);
      return [lo, lo + (i === 0 && slot === 0 ? 120 : 96 + random(7))];
    }) as [Window, Window];
    return { gag, actor, company, center: demo ? [120, -285, 200][slot] : (slot === 0 ? 70 + random(100) : 230 + random(170)) * (random(2) ? 1 : -1),
      twist: slot === 0 ? 'clear' : demo ? (slot === 1 ? 'dim' : 'shy') : twists[random(twists.length)],
      reverse: slot === 2, duration: (12 + slot) * fps, windows };
  });
  const number = Math.max(1, Math.round((Date.parse(day) - Date.parse(launchDay)) / dayMs) + 1);
  return { day, number, venue, shots };
}

export type Edition = ReturnType<typeof edition>;
export type InputKind = 'pan' | 'flash' | 'flip';
export type Command = [tick: number, kind: InputKind, value: number];
export type Exposure = { tick: number; commands: Command[]; timeout?: true };
export type Camera = { tick: number; pan: number; flash: boolean; reverse: boolean; target: number; lock: boolean; close: boolean; act: boolean; blocked: boolean; duck: boolean; progress: number };
const maxPan = 1000;
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

export function moment(shot: Assignment, tick: number) {
  const window = shot.windows.find(([from, to]) => tick >= from - 26 && tick <= to + 20);
  const act = !!window && tick >= window[0] && tick < window[1];
  const progress = !window ? 0 : tick < window[0] ? (tick - window[0] + 26) / 26 :
    tick >= window[1] ? 1 - (tick - window[1]) / 20 : 1;
  const target = shot.center + Math.round(Math.sin(tick / 45) * 25);
  const blocked = (shot.twist === 'crossing' || shot.twist === 'waiter') && shot.windows.some(([from, to]) =>
    (tick >= from - (shot.twist === 'waiter' ? 24 : 56) && tick < from) || (tick >= to && tick <= to + 28));
  return { act, progress, target, blocked };
}

export function createCamera(shot: Assignment) {
  let aim = 0;
  let pan = 0;
  let flash = false;
  let reverse = false;
  let lock = false;
  let focused = 0;
  let next = 0;
  let frame = moment(shot, 0);
  let duckUntil = -1;
  const preflash = shot.twist === 'shy' ? new Map(shot.windows.map(([lo, hi]) => [lo - 18, hi])) : undefined;
  let tick = -1;
  return (through: number, commands: readonly Command[]): Camera => {
    while (tick < through) {
      tick++;
      for (; next < commands.length && commands[next][0] === tick; next++) {
        const [, kind, value] = commands[next];
        if (kind === 'pan') aim = value;
        if (kind === 'flash') flash = value === 1;
        if (kind === 'flip') reverse = value === 1;
      }
      pan += clamp(aim - pan, -18, 18);
      frame = moment(shot, tick);
      if (flash && preflash?.has(tick)) duckUntil = preflash.get(tick)!;
      const distance = Math.abs(frame.target - pan);
      const visible = (shot.twist !== 'dim' || flash) && (shot.twist !== 'shy' || (!flash && tick >= duckUntil));
      const inFocus = visible && frame.act && reverse === shot.reverse && distance <= (lock ? 132 : 86) && !frame.blocked;
      focused = inFocus ? focused + 1 : 0;
      lock = focused >= 6;
    }
    return { ...frame, tick: tick, pan, flash, reverse, lock, duck: shot.twist === 'shy' && (flash || tick < duckUntil), close: Math.abs(frame.target - pan) <= 132 };
  };
}

export function replay(shot: Assignment, exposure: Exposure): Camera {
  return createCamera(shot)(exposure.tick, exposure.commands);
}

export type ShotResult = ReturnType<typeof evaluate>;

export function evaluate(shot: Assignment, exposure: Exposure) {
  const frame = replay(shot, exposure);
  const distance = Math.abs(frame.target - frame.pan);
  const interval = shot.windows.find(([lo, hi]) => exposure.tick >= lo && exposure.tick < hi);
  const reason = exposure.timeout ? 'late' : frame.reverse !== shot.reverse ? 'lens' :
    frame.blocked ? 'blocked' : !frame.act ? 'early' : shot.twist === 'dim' && !frame.flash ? 'dim' :
    frame.duck ? 'shy' : !frame.lock ? 'focus' : 'caught';
  const timing = reason === 'caught' && interval
    ? Math.max(43, 60 - Math.round(Math.abs(exposure.tick - (interval[0] + interval[1]) / 2) / 3.25))
    : 0;
  const framing = reason === 'late' ? 0 : Math.max(0, 40 - Math.round(distance / 5));
  const score = reason === 'caught' ? timing + framing : Math.min(25, framing);
  return { score, timing, framing, reason };
}

export function validateExposure(shot: Assignment, input: unknown): Exposure | undefined {
  if (!input || typeof input !== 'object') return;
  const { tick, commands, timeout } = input as Exposure;
  if (!Number.isInteger(tick) || tick < 0 || tick > shot.duration ||
      (timeout === true ? tick !== shot.duration : timeout !== undefined || tick >= shot.duration) ||
      !Array.isArray(commands) || commands.length > 288) return;
  let prevTick = -1;
  const seen = new Set<InputKind>();
  for (const row of commands) {
    if (!Array.isArray(row) || row.length !== 3) return;
    const [at, kind, value] = row;
    if (!Number.isInteger(at) || at < prevTick || at < 0 || at > tick || !Number.isInteger(value)) return;
    if (kind !== 'pan' && kind !== 'flash' && kind !== 'flip') return;
    if (kind === 'pan' ? Math.abs(value) > maxPan : value !== 0 && value !== 1) return;
    if (at !== prevTick) seen.clear();
    if (seen.has(kind)) return;
    seen.add(kind);
    prevTick = at;
  }
  return timeout ? { tick, commands, timeout: true } : { tick, commands };
}

export function grade(score: number) {
  return score >= 255 ? 'S' : score >= 210 ? 'A' : score >= 150 ? 'B' : 'C';
}

export function reference(shot: Assignment, window = 0): Exposure {
  const [lo, hi] = shot.windows[window];
  const tick = Math.floor((lo + hi) / 2);
  const commands: Command[] = [[0, 'pan', moment(shot, tick).target]];
  if (shot.reverse) commands.push([0, 'flip', 1]);
  if (shot.twist === 'dim') commands.push([0, 'flash', 1]);
  return { tick, commands };
}

export function caption(shot: Assignment, result: ShotResult) {
  return result.reason === 'caught' ? `${cast[shot.actor]} ${gags[shot.gag].verb}.` :
    ({ late: 'The assignment expired.', lens: 'The action was on the other lens.', blocked: 'A guest walked through the frame.',
      early: 'The tell was outside the frame’s timing.', dim: 'The action was too dark. Arm the flash.',
      shy: 'The flash startled the suspect.', focus: 'Pan to the tell and wait for the lock.' } as const)[result.reason] ?? 'The desk could not verify this exposure.';
}
