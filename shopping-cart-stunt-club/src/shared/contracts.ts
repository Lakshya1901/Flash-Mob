import type { edition } from './course.ts';
import type { Course, Event, Pose, Result } from './physics.ts';

export type Ghost = { name: string; actor: string; demo?: true; poses: Pose[] };
export type Trial = { events: Event[]; tick: number };
export type Challenge = { score: number; ghost: Ghost };
export type Heat = { bin: number; count: number };
export type Receipt = { id: string; url: string };
export type Roll = { id: string; day: string; course: Course; number: number; result?: Result; share?: Receipt };
export type Standing = { rank: number; percentile: number; count: number };
export type ScoreRow = { name: string; score: number; rank: number };
export type Edition = ReturnType<typeof edition>;
export type Start = { roll?: Roll; remaining: number; ghosts: Ghost[]; heat: Heat[]; edition: Edition };
export type Finish = { roll: Roll; standing: Standing; remaining: number; streak: number; best: number };
export type Bootstrap = {
  edition: Edition; archive: Edition[]; custom?: Course; author?: string; challenge?: Challenge; driver: string; identity: string; subreddit: string;
  signedIn: boolean; best: number; streak: number; remaining: number; unlocked: boolean; active?: Roll;
  ghosts: Ghost[]; heat: Heat[]; latest?: Roll; yesterday?: Challenge;
};
