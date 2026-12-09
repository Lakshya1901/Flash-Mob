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
    result.reason === 'tell' ? ['Caught Sneaking Around', 'Suspicious Behavior on the Wire'] :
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
export type LensBonusKind = 'telephoto' | 'stealth' | 'quick-snap';
export type LensRule = 'any' | LensBonusKind;
export const lensRules: readonly LensBonusKind[] = ['telephoto', 'stealth', 'quick-snap'];
export const lensRuleInfo: Record<LensRule, { label: string; desc: string }> = {
  any: { label: 'Open Lens', desc: 'Any framing & flash style allowed' },
  telephoto: { label: 'Telephoto Only', desc: 'Land a caught scoop using 2× Telephoto zoom' },
  stealth: { label: 'No-Flash Stealth', desc: 'Land a caught scoop with Flash disarmed' },
  'quick-snap': { label: 'Quick Snap', desc: 'Catch a scoop before 3.5s on the clock' },
};
export type CustomScoop = { venue: number; gag: number; lens: LensRule };
type Window = readonly [number, number];
export type Assignment = {
  gag: number;
  actor: number;
  company: [number, number, number, number];
  center: number;
  centerAlt: number;
  yOffset: number;
  twist: Twist;
  zoom: boolean;
  duration: number;
  windows: [Window, Window];
};

const gagHeightOffset: Record<typeof gags[number]['object'], number> = {
  bouquet: -18,
  ring: 48,
  cake: 52,
  toast: 16,
  ribbon: -88,
  note: 12,
  trophy: -28,
  pet: 74,
};

export function edition(day: string) {
  let state = seed('flash-mob/v2/' + day);
  const random = (max: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return Math.floor(state / 4294967296 * max);
  };
  const demo = day === demoDay;
  const venue = ((Math.round((Date.parse(day) - Date.parse(demoDay)) / dayMs) % venues.length) + venues.length) % venues.length;
  const twists: Twist[] = ['dim', 'shy', 'crossing', 'waiter'];
  const pool = gags.map((_, index) => index);
  const order = [random(pool.length), random(pool.length - 1), random(pool.length - 2)];
  const openings = [[126, 456], [174, 510], [186, 570]];
  const shots = order.map((index, slot): Assignment => {
    const gag = demo ? [0, 3, 1][slot] : pool.splice(index, 1)[0];
    const actor = gag === 0 ? 0 : demo ? [0, 2, 5][slot] : random(cast.length);
    const guests = Array.from({ length: cast.length }, (_, i) => i).filter((i) => i !== actor);
    let company: Assignment['company'] = [
      guests.splice(random(guests.length), 1)[0],
      guests.splice(random(guests.length), 1)[0],
      guests.splice(random(guests.length), 1)[0],
      guests.splice(random(guests.length), 1)[0],
    ];
    if (demo) company = [[1, 2, 3, 4], [3, 5, 4, 9], [7, 8, 6, 10]][slot] as Assignment['company'];
    const windows = openings[slot].map((opening, i): Window => {
      const lo = opening + (demo ? 0 : random(13) - 6);
      return [lo, lo + (i === 0 && slot === 0 ? 120 : 102 + random(9))];
    }) as [Window, Window];
    const center = demo ? [140, -290, 220][slot] : (slot === 0 ? 90 + random(130) : 180 + random(240)) * (random(2) ? 1 : -1);
    const centerAlt = demo ? [-190, 240, -240][slot] : -Math.sign(center || 1) * (150 + random(240));
    const yOffset = gagHeightOffset[gags[gag].object];
    return {
      gag,
      actor,
      company,
      center,
      centerAlt,
      yOffset,
      twist: slot === 0 ? 'clear' : demo ? (slot === 1 ? 'dim' : 'shy') : twists[random(twists.length)],
      zoom: slot === 2,
      duration: (13 + slot) * fps,
      windows,
    };
  });
  const number = Math.max(1, Math.round((Date.parse(day) - Date.parse(launchDay)) / dayMs) + 1);
  const bonusLens = lensRules[(number - 1) % lensRules.length];
  return { day, number, venue, bonusLens, shots };
}

export function parseCustomScoop(input: unknown): CustomScoop | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const raw = input as Partial<CustomScoop>;
  if (!Number.isInteger(raw.venue) || raw.venue! < 0 || raw.venue! >= venues.length) return undefined;
  if (!Number.isInteger(raw.gag) || raw.gag! < 0 || raw.gag! >= gags.length) return undefined;
  const lens: LensRule = raw.lens === 'telephoto' || raw.lens === 'stealth' || raw.lens === 'quick-snap' || raw.lens === 'any' ? raw.lens : 'any';
  return { venue: raw.venue!, gag: raw.gag!, lens };
}

export function customEdition(spec: CustomScoop): Edition {
  const s = seed(`flash-mob/custom/${spec.venue}/${spec.gag}/${spec.lens}`);
  const actor = spec.gag === 0 ? 0 : s % cast.length;
  const guests = Array.from({ length: cast.length }, (_, i) => i).filter((i) => i !== actor).slice(0, 4) as Assignment['company'];
  const twist: Twist = spec.lens === 'stealth' ? 'shy' : 'clear';
  const zoom = spec.lens === 'telephoto';
  const windows: [Window, Window] = spec.lens === 'quick-snap' ? [[120, 225], [360, 480]] : [[150, 270], [420, 540]];
  const shot: Assignment = {
    gag: spec.gag,
    actor,
    company: guests,
    center: 220 * (s % 2 ? 1 : -1),
    centerAlt: -220 * (s % 2 ? 1 : -1),
    yOffset: gagHeightOffset[gags[spec.gag].object],
    twist,
    zoom,
    duration: 13 * fps,
    windows,
  };
  return { day: demoDay, number: 0, venue: spec.venue, bonusLens: spec.lens === 'any' ? 'telephoto' : spec.lens, shots: [shot] };
}

export function evaluateLensRule(rule: LensRule, deck: Edition, exposures: readonly Exposure[]) {
  const earned = exposures.some((exp, index) => {
    const shot = deck.shots[index];
    if (!shot) return false;
    const res = evaluate(shot, exp);
    if (res.reason !== 'caught') return false;
    const endFrame = replay(shot, exp);
    if (rule === 'telephoto') return endFrame.zoom;
    if (rule === 'stealth') return !endFrame.flash;
    if (rule === 'quick-snap') return exp.tick <= 3.5 * fps;
    return true;
  });
  return { rule, label: lensRuleInfo[rule].label, desc: lensRuleInfo[rule].desc, earned };
}

export type Edition = ReturnType<typeof edition>;
export type InputKind = 'pan' | 'panY' | 'flash' | 'zoom';
export type Command = [tick: number, kind: InputKind, value: number];
export type Exposure = { tick: number; commands: Command[]; timeout?: true };
export type Camera = {
  tick: number;
  pan: number;
  panY: number;
  flash: boolean;
  zoom: boolean;
  target: number;
  targetY: number;
  lock: boolean;
  close: boolean;
  act: boolean;
  tell: boolean;
  blocked: boolean;
  blockerX: number;
  duck: boolean;
  progress: number;
};

const maxPan = 1000;
const maxPanY = 280;
export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));

function smoothstep(edge0: number, edge1: number, x: number) {
  if (!Number.isFinite(edge0) || !Number.isFinite(edge1)) return 0;
  const span = Math.max(1, edge1 - edge0);
  const t = clamp((x - edge0) / span, 0, 1);
  return t * t * (3 - 2 * t);
}

export function moment(shot: Assignment, tick: number) {
  const [w0, w1] = shot.windows;
  const activeWin = shot.windows.find(([from, to]) => tick >= from - 45 && tick <= to + 24);
  const act = !!activeWin && tick >= activeWin[0] && tick < activeWin[1];
  const tell = !!activeWin && !act && tick >= activeWin[0] - 45 && tick < activeWin[0];
  const progress = !activeWin ? 0 : tick < activeWin[0] ? smoothstep(activeWin[0] - 45, activeWin[0], tick) * 0.55 :
    tick >= activeWin[1] ? 1 - (tick - activeWin[1]) / 24 : 0.55 + 0.45 * smoothstep(activeWin[0], activeWin[1], tick);

  // Suspect patrols smoothly between opposite sides of the room between Act 1 and Act 2!
  const moveStart = w0[1] + 10;
  const moveEnd = w1[0] - 25;
  const transition = shot.centerAlt !== shot.center ? smoothstep(moveStart, moveEnd, tick) : 0;
  const startDrift = w0[0] > 30 ? (1 - smoothstep(0, w0[0] - 30, tick)) * -Math.sign(shot.center || 1) * 160 : 0;
  const baseX = shot.center + (shot.centerAlt - shot.center) * transition + startDrift;
  const target = Math.round(baseX + Math.sin(tick / 36) * 26);

  const reachWave = act && Number.isFinite(activeWin![1])
    ? Math.sin(((tick - activeWin![0]) / Math.max(1, activeWin![1] - activeWin![0])) * Math.PI)
    : 0;
  const targetY = Math.round(shot.yOffset * (0.45 + 0.55 * reachWave) + Math.cos(tick / 42) * 14);

  let blocked = false;
  let blockerX = -9999;
  if (shot.twist === 'crossing' || shot.twist === 'waiter') {
    const preLen = shot.twist === 'waiter' ? 32 : 54;
    const sweep = shot.windows.find(([from, to]) => (tick >= from - preLen - 28 && tick < from + 2) || (tick >= to - 2 && tick <= to + 56));
    if (sweep) {
      const [from, to] = sweep;
      if (tick < from + 2) {
        const p = (tick - (from - preLen - 28)) / (preLen + 30);
        blockerX = target + (p - 0.55) * 460;
        blocked = tick >= from - preLen && tick < from;
      } else {
        const p = (tick - (to - 2)) / 58;
        blockerX = target + (0.45 - p) * 460;
        blocked = tick >= to && tick <= to + 28;
      }
    }
  }
  return { act, tell, progress, target, targetY, blocked, blockerX };
}

export function createCamera(shot: Assignment) {
  let aim = 0;
  let aimY = 0;
  let pan = 0;
  let panY = 0;
  let flash = false;
  let zoom = false;
  let lock = false;
  let focused = 0;
  let next = 0;
  let frame = moment(shot, 0);
  let duckUntil = -1;
  let tick = -1;
  return (through: number, commands: readonly Command[]): Camera => {
    while (tick < through) {
      tick++;
      for (; next < commands.length && commands[next][0] === tick; next++) {
        const [, kind, value] = commands[next];
        if (kind === 'pan') aim = value;
        if (kind === 'panY') aimY = value;
        if (kind === 'flash') flash = value === 1;
        if (kind === 'zoom') zoom = value === 1;
      }
      pan += clamp(aim - pan, -48, 48);
      panY += clamp(aimY - panY, -28, 28);
      frame = moment(shot, tick);
      if (shot.twist === 'shy' && flash) duckUntil = tick + 18;
      const distance = Math.hypot(frame.target - pan, (frame.targetY - panY) * 1.1);
      const visible = (shot.twist !== 'dim' || flash) && (shot.twist !== 'shy' || (!flash && tick >= duckUntil));
      const radius = zoom ? (lock ? 190 : 148) : (lock ? 172 : 132);
      const inFocus = visible && frame.act && (!shot.zoom || zoom) && distance <= radius && !frame.blocked;
      focused = inFocus ? focused + 1 : 0;
      lock = focused >= (zoom ? 2 : 4);
    }
    const dist = Math.hypot(frame.target - pan, frame.targetY - panY);
    return {
      ...frame,
      tick,
      pan,
      panY,
      flash,
      zoom,
      lock,
      duck: shot.twist === 'shy' && (flash || tick < duckUntil),
      close: dist <= 145,
    };
  };
}

export function replay(shot: Assignment, exposure: Exposure): Camera {
  return createCamera(shot)(exposure.tick, exposure.commands);
}

export type ShotResult = ReturnType<typeof evaluate>;

export function evaluate(shot: Assignment, exposure: Exposure) {
  const frame = replay(shot, exposure);
  const distance = Math.hypot(frame.target - frame.pan, (frame.targetY - frame.panY) * 1.1);
  const interval = shot.windows.find(([lo, hi]) => exposure.tick >= lo && exposure.tick < hi);
  const reason = exposure.timeout ? 'late' : (shot.zoom && !frame.zoom) ? 'zoom' :
    frame.blocked ? 'blocked' : (!frame.act && frame.tell) ? 'tell' : !frame.act ? 'early' :
    shot.twist === 'dim' && !frame.flash ? 'dim' :
    frame.duck ? 'shy' : !frame.lock ? 'focus' : 'caught';
  const timing = reason === 'caught' && interval
    ? Math.max(44, 60 - Math.round(Math.abs(exposure.tick - (interval[0] + interval[1]) / 2) / 3.4))
    : 0;
  const zoomBonus = frame.zoom && reason === 'caught' ? 6 : 0;
  const framing = reason === 'late' ? 0 : clamp(40 - Math.round(distance / 5.2) + zoomBonus, 0, 40);
  const score = reason === 'caught' ? timing + framing :
    reason === 'tell' ? Math.min(45, 22 + Math.round(framing * 0.6)) :
    Math.min(25, framing);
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
    if (kind !== 'pan' && kind !== 'panY' && kind !== 'flash' && kind !== 'zoom') return;
    if (kind === 'pan' ? Math.abs(value) > maxPan : kind === 'panY' ? Math.abs(value) > maxPanY : value !== 0 && value !== 1) return;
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
  const pose = moment(shot, tick);
  const commands: Command[] = [
    [0, 'pan', pose.target],
    [0, 'panY', pose.targetY],
  ];
  if (shot.zoom) commands.push([0, 'zoom', 1]);
  if (shot.twist === 'dim') commands.push([0, 'flash', 1]);
  return { tick, commands };
}

export function caption(shot: Assignment, result: ShotResult) {
  return result.reason === 'caught' ? `${cast[shot.actor]} ${gags[shot.gag].verb}.` :
    ({
      late: 'The assignment expired before the scoop.',
      zoom: 'Too far away! Switch to 2× Telephoto to lock the detail.',
      blocked: 'A party guest photobombed right across the lens!',
      tell: 'Caught them sneaking! Wait a beat for the grab.',
      early: 'Nothing suspicious yet — wait for the shifty tell.',
      dim: 'Too dark for print! Arm the Flash (F) first.',
      shy: 'Camera-shy suspect ducked your flash! Disarm Flash.',
      focus: 'Center the reticle on the action until Focus locks green.',
    } as const)[result.reason] ?? 'The desk could not verify this exposure.';
}
