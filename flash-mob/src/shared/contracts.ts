import type { Edition, Exposure, ShotResult } from './roll.ts';

export type Mode = 'official' | 'practice' | 'archive';
export type Score = { rank: number; percentile: number; players: number };
export type Roll = {
  id: string;
  day: string;
  started: number;
  shots: Exposure[];
};
export type Result = {
  score: number;
  details: ShotResult[];
  grade: string;
};
export type Published = { id: string; url: string; at: number };
export type Run = Roll & { result?: Result; share?: Published };
export type BoardRow = { name: string; score: number; rank: number };
export type FrontPage =
  | { status: 'sample' | 'closing' | 'empty' }
  | { status: 'winner'; day: string; username: string; votes: number; title: string; shot: number; exposure: Exposure };
export type Bootstrap = {
  edition: Edition;
  archive: { day: string; number: number; venue: number }[];
  run?: Run;
  board: BoardRow[];
  standing?: Score;
  streak: number;
  best: number;
  frontPage: FrontPage;
  signedIn: boolean;
  identity: string;
  subreddit: string;
};
