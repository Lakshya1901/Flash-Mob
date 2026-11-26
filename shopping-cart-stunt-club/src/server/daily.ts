import { randomUUID } from 'node:crypto';
import { dayAt, edition, seed } from '../shared/course.ts';
import type { Bootstrap, Challenge, Finish, Ghost, Heat, Roll, Start, Trial } from '../shared/contracts.ts';
import { replay, validTrace, type Course } from '../shared/physics.ts';
import { read, type Store } from './store.ts';

export type Viewer = { id: string; username: string; subreddit: string; post?: Course; postId?: string; author?: string; trial?: unknown };
type Player = { name: string; days: string[]; best: number };
type Ledger = { rolls: Roll[] };
type Community = { ghosts: Ghost[]; heat: Heat[]; record?: Challenge };
const empty: Community = { ghosts: [], heat: [] };
const maximum = 3;
const graceMs = 15 * 60_000;

export class GameError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

export const currentDay = (date: Date) => date.toISOString().slice(0, 10);
export const ledgerKey = (day: string, actor: string) => `ledger:${day}:${actor}`;
const communityKey = (day: string) => `road:${day}`;
const accountKey = (actor: string) => `player:${actor}`;
const boardKey = (day: string) => `board:${day}`;

function streak(player: Player | undefined, day: string) {
  let date = player?.days.includes(day) ? day : dayAt(-1, day);
  const days = new Set(player?.days ?? []);
  let total = 0;
  while (days.has(date)) { total++; date = dayAt(-1, date); }
  return total;
}

function rankGhost(ghost: Ghost, day: string) {
  return seed(day + '/' + ghost.actor);
}

export function verifyTrial(course: Course, value: unknown, name: string) {
  if (!value || typeof value !== 'object') return;
  const input = value as Partial<Trial>;
  const events = validTrace(input.events);
  if (!events || !Number.isInteger(input.tick)) return;
  const { result, consumed, poses } = replay(course, events, true);
  if (!result || result.tick !== input.tick || consumed !== events.length) return;
  const challenge: Challenge = { score: result.score, ghost: { name, actor: 'course-author', poses } };
  return { trial: { events, tick: result.tick }, challenge };
}

export class Daily {
  constructor(readonly store: Store, private clock: () => Date) {}

  private async snapshot(day: string, actor: string) {
    const road = await this.store.get<Community>(communityKey(day)) ?? empty;
    return { ghosts: road.ghosts.filter((ghost) => ghost.actor !== actor).slice(0, 4), heat: road.heat };
  }

  async bootstrap(viewer: Viewer): Promise<Bootstrap> {
    const day = currentDay(this.clock());
    const [ledger, profile, road, yesterday] = await Promise.all([
      viewer.id ? this.store.get<Ledger>(ledgerKey(day, viewer.id)) : undefined,
      viewer.id ? this.store.get<Player>(accountKey(viewer.id)) : undefined,
      this.snapshot(day, viewer.id),
      this.store.get<Community>(communityKey(dayAt(-1, day))),
    ]);
    const rolls = ledger?.rolls ?? [];
    return { ...road, yesterday: yesterday?.record, edition: edition(day), archive: Array.from({ length: 5 }, (_, i) => edition(dayAt(-i - 1, day))),
      custom: viewer.post, author: viewer.author,
      challenge: viewer.post && viewer.author ? verifyTrial(viewer.post, viewer.trial, viewer.author)?.challenge : undefined, driver: viewer.username, identity: viewer.id, subreddit: viewer.subreddit, signedIn: !!viewer.id,
      remaining: maximum - rolls.length, streak: streak(profile, day), best: profile?.best ?? 0,
      unlocked: rolls.some((roll) => !!roll.result), active: rolls.find((roll) => !roll.result), latest: rolls.findLast((roll) => !!roll.result) };
  }

  async start(viewer: Viewer): Promise<Start> {
    const day = currentDay(this.clock());
    const deck = edition(day);
    const key = ledgerKey(day, viewer.id);
    const road = await this.snapshot(day, viewer.id);
    if (!viewer.id || viewer.post) return { ...road, remaining: viewer.id ? maximum : 0, edition: deck };
    return this.store.change<Start>([key], ([raw]) => {
      const ledger = read<Ledger>(raw) ?? { rolls: [] };
      const active = ledger.rolls.find((roll) => !roll.result);
      const remaining = maximum - ledger.rolls.length;
      if (active || !remaining) return { result: { ...road, roll: active, remaining, edition: deck } };
      const roll: Roll = { id: randomUUID(), day, course: deck.course, number: ledger.rolls.length + 1 };
      ledger.rolls.push(roll);
      return { result: { ...road, roll, remaining: remaining - 1, edition: deck }, writes: [{ key, value: ledger }] };
    });
  }

  async get(viewer: Viewer, day: string, id: string) {
    const ledger = await this.store.get<Ledger>(ledgerKey(day, viewer.id));
    return ledger?.rolls.find((roll) => roll.id === id);
  }

  async finish(viewer: Viewer, payload: { id?: unknown; day?: unknown; events?: unknown; tick?: unknown }): Promise<Finish> {
    if (!viewer.id || viewer.post) throw new GameError('Open the daily hub to rank a stunt.', 401);
    const today = currentDay(this.clock());
    const { day, id, tick } = payload;
    const events = validTrace(payload.events);
    if (typeof id !== 'string' || typeof day !== 'string' || !events || !Number.isInteger(tick) ||
        (day !== today && day !== dayAt(-1, today))) throw new GameError('This stunt trace is unavailable.', 409);
    const key = ledgerKey(day, viewer.id);
    const player = accountKey(viewer.id);
    const feed = communityKey(day);
    const result = await this.store.change([key, player, feed], ([raw, stored, road]) => {
      const ledger = read<Ledger>(raw);
      const roll = ledger?.rolls.find((run) => run.id === id);
      if (!roll || !ledger) throw new GameError('Start the stunt again from the daily hub.', 404);
      const previous = read<Player>(stored);
      if (roll.result) return { result: { roll, remaining: maximum - ledger.rolls.length, player: previous } };
      if (day !== today && this.clock().getTime() >= Date.parse(today + 'T00:00:00Z') + graceMs) {
        throw new GameError('The previous daily edition has closed.', 409);
      }
      const checked = replay(roll.course, events, true);
      if (!checked.result || checked.result.tick !== tick || checked.consumed !== events.length) {
        throw new GameError('The recorded landing could not be verified.');
      }
      roll.result = checked.result;
      const identity: Player = { name: viewer.username, best: Math.max(checked.result.score, previous?.best ?? 0),
        days: [...new Set([...(previous?.days ?? []), day])].sort().slice(-730) };
      const entry: Ghost = { name: viewer.username, actor: viewer.id, poses: checked.poses };
      const current = read<Community>(road) ?? { ghosts: [], heat: [] };
      if (!current.record || checked.result.score > current.record.score) {
        current.record = { score: checked.result.score, ghost: entry };
      }
      const occupied = current.ghosts.findIndex((ghost) => ghost.actor === viewer.id);
      if (occupied >= 0) current.ghosts[occupied] = entry;
      else current.ghosts.push(entry);
      current.ghosts.sort((a, b) => rankGhost(a, day) - rankGhost(b, day));
      current.ghosts = current.ghosts.slice(0, 12);
      if (checked.result.reason === 'wreck') {
        const bin = Math.max(0, Math.min(47, Math.floor(checked.result.impact / 45)));
        const existing = current.heat.find((item) => item.bin === bin);
        if (existing) existing.count++;
        else current.heat.push({ bin, count: 1 });
      }
      const best = Math.max(...ledger.rolls.map((row) => row.result?.score ?? 0));
      return { result: { roll, remaining: maximum - ledger.rolls.length, player: identity }, writes: [
        { key, value: ledger }, { key: player, value: identity }, { key: feed, value: current },
        { key: boardKey(day), add: { member: viewer.id, score: best } },
      ] };
    });
    const board = await this.store.range(boardKey(day), 0, -1, { reverse: true });
    const score = board.find((row) => row.member === viewer.id)?.score ?? result.roll.result!.score;
    const below = board.filter((item) => item.score < score).length;
    const above = board.filter((item) => item.score > score).length;
    return { roll: result.roll, remaining: result.remaining, best: result.player?.best ?? score,
      streak: streak(result.player, today), standing: { rank: above + 1, count: board.length,
        percentile: board.length > 1 ? Math.round(100 * below / (board.length - 1)) : 0 } };
  }

  async standings() {
    const day = currentDay(this.clock());
    const showed = await this.store.range(boardKey(day), 0, 11, { reverse: true });
    return Promise.all(showed.map(async ({ score, member }) => {
      const owner = await this.store.get<Player>(accountKey(member));
      return { name: owner?.name ?? 'Driver', score, rank: showed.findIndex((row) => row.score === score) + 1 };
    }));
  }
}
