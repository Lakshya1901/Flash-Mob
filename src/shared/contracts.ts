import type { CustomScoop, Edition, Exposure, ShotResult } from './roll.ts';

export type Mode = 'official' | 'practice' | 'archive' | 'custom';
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
  bonusLens?: { label: string; earned: boolean };
};
export type Published = { id: string; url: string; at: number };
export type ScoopItem = {
  id: string;
  url: string;
  username: string;
  headline: string;
  caption: string;
  score: number;
  votes: number;
  grade: string;
  shot: number;
  at: number;
};
export type ScoopsResponse = {
  day: string;
  edition: number;
  scoops: ScoopItem[];
  threadUrl?: string;
};
export type Run = Roll & { result?: Result; share?: Published };
export type BoardRow = { name: string; score: number; rank: number };
export type FrontPage =
  | { status: 'sample' | 'closing' | 'empty' }
  | { status: 'winner'; day: string; username: string; votes: number; title: string; shot: number; exposure: Exposure; url?: string };
export type Bootstrap = {
  edition: Edition;
  archive: { day: string; number: number; venue: number }[];
  custom?: CustomScoop;
  author?: string;
  run?: Run;
  board: BoardRow[];
  standing?: Score;
  streak: number;
  best: number;
  frontPage: FrontPage;
  threadUrl?: string;
  signedIn: boolean;
  identity: string;
  subreddit: string;
};
