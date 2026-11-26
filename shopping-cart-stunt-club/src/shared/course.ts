import { cargos, geometry, replay, type Cargo, type Course, type Event } from './physics.ts';

const dayMs = 86_400_000;
export const demoDay = '2026-11-25';
const launchDay = '2026-11-01';
const rotation: Cargo[] = ['cake', 'bowl', 'eggs', 'balloons', 'melon'];

export function dayAt(offset = 0, day = new Date().toISOString().slice(0, 10)) {
  return new Date(Date.parse(day + 'T00:00:00Z') + offset * dayMs).toISOString().slice(0, 10);
}

export function seed(text: string) {
  let n = 2166136261;
  for (const ch of text) n = Math.imul(n ^ ch.charCodeAt(0), 16777619);
  return n >>> 0;
}

function candidates(): Event[][] {
  const bank: Event[][] = [[], [[1, -1], [37, 0]], [[1, 1], [37, 0]]];
  for (const start of [72, 95, 110, 127, 145]) for (const length of [8, 15, 22, 30]) {
    bank.push([[start, -1], [start + length, 0]], [[start, 1], [start + length, 0]]);
  }
  // A short countersteer keeps fragile cargo level after a bank.
  for (const [start, correction, release] of [[72, 84, 89], [72, 84, 96], [90, 106, 111], [90, 106, 118], [100, 116, 121]]) {
    bank.push([[start, -1], [correction, 1], [release, 0]], [[start, 1], [correction, -1], [release, 0]]);
  }
  return bank;
}
const traces = candidates();

export function reference(course: Course): Event[] | undefined {
  return traces.find((input) => replay(course, input).result!.stars === 3);
}

export function custom(cargo: Cargo, ramp: number, wind: number, variant = 0, chosenSeed?: number): Course {
  const spec: Course = { v: 1, cargo, ramp, wind, offset: variant, seed: chosenSeed ?? seed([cargo, ramp, wind].join('/')) };
  if (reference(spec)) return spec;
  const base = { ...spec, offset: 0 };
  const { result, state } = replay(base, []);
  if (result!.stars >= 2 && (cargo === 'balloons' || cargo === 'melon')) {
    const centered = { ...base, offset: Math.round(state.x - geometry(base).center) };
    if (reference(centered)) return centered;
  }
  return reference(base) ? base : spec;
}

export function parseCustom(input: unknown) {
  if (!input || typeof input !== 'object') return;
  const { cargo, ramp, wind } = input as Course;
  if (!cargos.includes(cargo) || !Number.isInteger(ramp) || !Number.isInteger(wind) ||
     ramp < 0 || ramp > 4 || wind < -2 || wind > 2) return;
  return custom(cargo, ramp, wind);
}

export function edition(day: string) {
  const gap = Math.round((Date.parse(day) - Date.parse(demoDay)) / dayMs);
  const selected = rotation[((gap % 5) + 5) % 5];
  const hash = seed('cart/v1/' + day);
  const course = day === demoDay ? custom('cake', 2, 0, 0, hash) :
    custom(selected, hash % 5, (hash >>> 8) % 5 - 2, (hash >>> 17) % 23 - 11, hash);
  // Keep editions that were already played reproducible under the original rules.
  if (day > demoDay) course.bank = (hash >>> 12) % 2 ? 1 : -1;
  const number = Math.max(1, 1 + Math.round((Date.parse(day) - Date.parse(launchDay)) / dayMs));
  return { day, number, course };
}
