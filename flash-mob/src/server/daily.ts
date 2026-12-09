import { randomUUID } from 'node:crypto';
import { dayAt, edition, evaluate, evaluateLensRule, grade, validateExposure, type CustomScoop } from '../shared/roll.ts';
import type { Bootstrap, Result, Run, Score } from '../shared/contracts.ts';
import { read, type Store } from './store.ts';

export type Viewer = { id: string; username: string; subreddit: string; postId?: string; post?: CustomScoop; author?: string };
export type Profile = { days: string[]; best: number; name: string };
export const graceMs = 15 * 60_000;

export class GameError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export const runKey = (day: string, id: string) => `run:${day}:${id}`;
export const profileKey = (id: string) => `player:${id}`;
export const boardKey = (day: string) => `board:${day}`;

export function currentDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function streak(profile: Profile | undefined, today: string) {
  const days = new Set(profile?.days ?? []);
  let day = days.has(today) ? today : dayAt(-1, today);
  let count = 0;
  while (days.has(day)) {
    count++;
    day = dayAt(-1, day);
  }
  return count;
}

export class Daily {
  constructor(readonly store: Store, private clock: () => Date) {}

  async start(viewer: Viewer) {
    if (!viewer.id) throw new GameError('Sign in for an official roll.', 401);
    const day = currentDay(this.clock());
    const key = runKey(day, viewer.id);
    const fresh: Run = { id: randomUUID(), day, started: this.clock().getTime(), shots: [] };
    return this.store.change([key], ([existing]) => {
      const result = read<Run>(existing);
      return result ? { result } : { result: fresh, writes: [{ key, value: fresh }] };
    });
  }

  async checkpoint(viewer: Viewer, payload: { day?: unknown; id?: unknown; shots?: unknown }) {
    if (!viewer.id) throw new GameError('Sign in for an official roll.', 401);
    const today = currentDay(this.clock());
    const { day, id, shots } = payload;
    const rollover = Date.parse(today + 'T00:00:00Z');
    if (typeof day !== 'string' || typeof id !== 'string' || !Array.isArray(shots) || shots.length < 1 || shots.length > 3 ||
        (day !== today && day !== dayAt(-1, today))) throw new GameError('That edition has closed.', 409);
    const deck = edition(day);
    const verified = shots.map((shot, index) => validateExposure(deck.shots[index], shot));
    if (verified.some((shot) => !shot)) throw new GameError('The exposure trace is invalid.');
    const clean = verified as NonNullable<(typeof verified)[number]>[];
    const key = runKey(day, viewer.id);
    const account = profileKey(viewer.id);
    return this.store.change([key, account], ([existing, owner]) => {
      const run = read<Run>(existing);
      if (!run || run.id !== id) throw new GameError('Roll not found.', 404);
      if (clean.length < run.shots.length || run.shots.some((shot, index) => JSON.stringify(shot) !== JSON.stringify(clean[index]))) {
        throw new GameError('This roll has newer photos. Reopen today’s roll to continue.', 409);
      }
      if (clean.length === run.shots.length) return { result: run };
      if (day !== today && this.clock().getTime() >= rollover + graceMs) throw new GameError('That edition has closed.', 409);
      const updated: Run = { ...run, shots: clean };
      if (clean.length < 3) return { result: updated, writes: [{ key, value: updated }] };
      const details = clean.map((shot, index) => evaluate(deck.shots[index], shot));
      const score = details.reduce((sum, shot) => sum + shot.score, 0);
      const lensCheck = evaluateLensRule(deck.bonusLens, deck, clean);
      const result: Result = { score, grade: grade(score), details, bonusLens: { label: lensCheck.label, earned: lensCheck.earned } };
      updated.result = result;
      const previous = read<Profile>(owner);
      const days = [...new Set([...(previous?.days ?? []), day])].sort().slice(-730);
      const profile: Profile = { days, best: Math.max(previous?.best ?? 0, score), name: viewer.username };
      return { result: updated, writes: [
        { key, value: updated },
        { key: account, value: profile },
        { key: boardKey(day), add: { member: viewer.id, score } },
      ] };
    });
  }

  async standing(day: string, score: number): Promise<Score> {
    const { count: players, below, above } = await this.store.scoreCounts(boardKey(day), score);
    return { players, rank: above + 1, percentile: players < 2 ? 0 : Math.round(100 * below / (players - 1)) };
  }

  async board(day: string) {
    const scores = await this.store.range(boardKey(day), 0, 11, { reverse: true });
    return Promise.all(scores.map(async ({ member, score }) => {
      const player = await this.store.get<Profile>(profileKey(member));
      return { name: player?.name ?? 'Photographer', score, rank: scores.findIndex((row) => row.score === score) + 1 };
    }));
  }

  async bootstrap(viewer: Viewer, frontPage: Bootstrap['frontPage']): Promise<Bootstrap> {
    const day = currentDay(this.clock());
    const [run, profile, board] = await Promise.all([
      viewer.id ? this.store.get<Run>(runKey(day, viewer.id)) : undefined,
      viewer.id ? this.store.get<Profile>(profileKey(viewer.id)) : undefined,
      this.board(day),
    ]);
    const archive = Array.from({ length: 5 }, (_, i) => {
      const { day: date, venue, number } = edition(dayAt(-i - 1, day));
      return { day: date, number, venue };
    });
    return { edition: edition(day), archive, ...(viewer.post && { custom: viewer.post }), ...(viewer.author && { author: viewer.author }),
      run, board, standing: run?.result && await this.standing(day, run.result.score),
      streak: streak(profile, day), best: profile?.best ?? 0, frontPage, signedIn: !!viewer.id, identity: viewer.id, subreddit: viewer.subreddit };
  }
}
