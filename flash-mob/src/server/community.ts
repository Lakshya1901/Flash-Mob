import { caption, dayAt, edition, fps, gags, replay, scoopHeadlines, type CustomScoop } from '../shared/roll.ts';
import type { FrontPage, Published, Run, ScoopItem } from '../shared/contracts.ts';
import { boardKey, currentDay, GameError, graceMs, profileKey, runKey, type Profile, type Viewer } from './daily.ts';
import { read, type Store } from './store.ts';

export type Comment = Published & { username: string; parent: string; body: string; score: number; excluded: boolean };
export interface RedditActions {
  parent(): Promise<string | undefined>;
  threadUrl?(subreddit: string): Promise<string | undefined>;
  submit(parent: string, body: string, viewer: Viewer): Promise<Comment>;
  find(viewer: Viewer, parent: string, body: string): Promise<Comment | undefined>;
  comment(id: string): Promise<Comment | undefined>;
  join(viewer: Viewer): Promise<void>;
  award(username: string): Promise<'applied' | 'already' | 'preserved' | 'pending'>;
  publishPost?(spec: CustomScoop, viewer: Viewer): Promise<Published>;
}
type Filing = { parent: string; body: string; shot: number; angle?: number; published?: Published };
type Scoop = { day: string; id: string; commentId: string; url?: string; username: string; votes: number; shot: number; angle?: number; at: number };
type Issue = { offset: number; best?: Scoop; done?: true; observedAt?: number };

const filingKey = (day: string, id: string) => `file:${day}:${id}`;
const indexKey = (day: string) => `files:${day}`;
const issueKey = (day: string) => `issue:${day}`;

export function shareBody(run: Run, shot: number, angle = 0) {
  const deck = edition(run.day);
  const assignment = deck.shots[shot];
  const result = run.result!.details[shot];
  const recipe = run.shots[shot];
  const lens = replay(assignment, recipe).zoom ? '2× Telephoto' : '1× Wide';
  const bonus = run.result?.bonusLens?.earned ? `\n★ Bonus Lens Earned: **${run.result.bonusLens.label}**` : '';
  return `**Flash Mob · Edition ${deck.number} · ${run.result!.grade}**  \nShot ${shot + 1} · **${result.score}/100** · ${lens} · ${(recipe.tick / fps).toFixed(1)}s  \n>!${scoopHeadlines(assignment, result)[angle]}. ${caption(assignment, result)}!<\n\nFlash desk receipt ${run.id}.${bonus}`;
}

function recognizable(comment: Comment, filing: Filing, name?: string) {
  return !comment.excluded && comment.parent === filing.parent && comment.body.trim() === filing.body.trim() &&
    comment.username.toLowerCase() === name?.toLowerCase();
}

export class Newsroom {
  constructor(private store: Store, private reddit: RedditActions, private clock: () => Date) {}

  async publish(viewer: Viewer, day: string, shot: number, angle = 0) {
    if (!viewer.id) throw new GameError('Sign in to publish a scoop.', 401);
    if (day !== currentDay(this.clock()) || !Number.isInteger(shot) || shot < 0 || shot > 2) {
      throw new GameError('Only a completed current roll can be filed.');
    }
    if (angle !== 0 && angle !== 1) throw new GameError('Choose a headline from the photo desk.');
    const rollKey = runKey(day, viewer.id);
    const key = filingKey(day, viewer.id);
    const parent = await this.reddit.parent();
    if (!parent) throw new GameError('A moderator must create the Flash Mob hub before you can publish.', 409);
    const { filing, fresh } = await this.store.change([rollKey, key], ([value, record]) => {
      const run = read<Run>(value);
      if (!run?.result) throw new GameError('Finish your daily roll first.', 409);
      const prior = read<Filing>(record);
      if (prior) return { result: { filing: prior, fresh: false } };
      const filing: Filing = { parent, shot, angle, body: shareBody(run, shot, angle) };
      return { result: { filing, fresh: true }, writes: [{ key, value: filing }] };
    });
    if (filing.published) return filing.published;
    let comment = await this.reddit.find(viewer, filing.parent, filing.body).catch(() => undefined);
    if (!comment && fresh) {
      try {
        comment = await this.reddit.submit(filing.parent, filing.body, viewer);
      } catch {
        comment = await this.reddit.find(viewer, filing.parent, filing.body).catch(() => undefined);
      }
    }
    if (!comment || !recognizable(comment, filing, viewer.username)) {
      throw new GameError('Reddit has not confirmed the reply. Check its status from this roll.', 409);
    }
    const published = { id: comment.id, url: comment.url, at: comment.at };
    return this.store.change([rollKey, key], ([roll]) => ({
      result: published,
      writes: [
        { key, value: { ...filing, published } },
        { key: rollKey, value: { ...read<Run>(roll), share: published } },
        { key: indexKey(day), add: { member: viewer.id, score: published.at } },
      ],
    }));
  }

  async threadUrl(subreddit: string) {
    if (this.reddit.threadUrl) return this.reddit.threadUrl(subreddit);
    const parent = await this.reddit.parent();
    if (!parent) return undefined;
    const sub = subreddit.replace(/^r\//, '').trim();
    return sub && !sub.includes(' ') ? `https://www.reddit.com/r/${sub}/comments/${parent.replace(/^t3_/, '')}` : undefined;
  }

  async scoops(day = currentDay(this.clock())): Promise<ScoopItem[]> {
    const rows = await this.store.range(indexKey(day), 0, 49);
    const deck = edition(day);
    const items = await Promise.all(rows.map(async ({ member }) => {
      const [filing, profile, run] = await Promise.all([
        this.store.get<Filing>(filingKey(day, member)),
        this.store.get<Profile>(profileKey(member)),
        this.store.get<Run>(runKey(day, member)),
      ]);
      if (!filing?.published || !run?.result) return undefined;
      const live = await this.reddit.comment(filing.published.id).catch(() => undefined);
      if (!live || !recognizable(live, filing, profile?.name)) return undefined;
      const assignment = deck.shots[filing.shot];
      const detail = run.result.details[filing.shot];
      if (!assignment || !detail) return undefined;
      const headline = filing.angle === undefined
        ? gags[assignment.gag].headline
        : scoopHeadlines(assignment, detail)[filing.angle] ?? gags[assignment.gag].headline;
      return {
        id: live.id,
        url: live.url || filing.published.url,
        username: live.username,
        headline,
        caption: caption(assignment, detail),
        score: detail.score,
        votes: live.score,
        grade: run.result.grade,
        shot: filing.shot,
        at: live.at,
      } satisfies ScoopItem;
    }));
    return items.filter((item): item is ScoopItem => !!item)
      .sort((a, b) => b.votes - a.votes || b.score - a.score || a.at - b.at || a.id.localeCompare(b.id));
  }

  async frontPage(): Promise<FrontPage> {
    const day = dayAt(-1, currentDay(this.clock()));
    let issue = await this.store.get<Issue>(issueKey(day));
    if (issue?.done && issue.best) {
      const winner = issue.best;
      const filing = await this.store.get<Filing>(filingKey(day, winner.id));
      const live = filing?.published ? await this.reddit.comment(filing.published.id).catch(() => undefined) : undefined;
      if (!live || !filing || !recognizable(live, filing, winner.username)) {
        await this.close(day, true);
        issue = await this.store.get<Issue>(issueKey(day));
      }
    }
    if (issue?.done && issue.best) {
      const { id, username, shot, votes, url } = issue.best;
      const [run, filing] = await Promise.all([
        this.store.get<Run>(runKey(day, id)),
        url ? undefined : this.store.get<Filing>(filingKey(day, id)),
      ]);
      if (run?.result && run.shots[shot]) {
        const assignment = edition(day).shots[shot];
        const title = issue.best.angle === undefined ? gags[assignment.gag].headline :
          scoopHeadlines(assignment, run.result.details[shot])[issue.best.angle];
        return {
          status: 'winner',
          day,
          username,
          shot,
          votes,
          title,
          exposure: run.shots[shot],
          url: url ?? filing?.published?.url,
        };
      }
    }
    const candidates = await this.store.size(indexKey(day));
    if (candidates && !issue?.done) return { status: 'closing' };
    return { status: issue?.done ? 'empty' : 'sample' };
  }

  async close(day = dayAt(-1, currentDay(this.clock())), forceEligibility = false) {
    const today = currentDay(this.clock());
    if (day >= today || this.clock().getTime() < Date.parse(dayAt(1, day) + 'T00:00:00Z') + graceMs) return;
    const key = issueKey(day);
    let previous = await this.store.get<Issue>(key);
    if (previous?.done && previous.best) {
      const winner = previous.best;
      const filing = await this.store.get<Filing>(filingKey(day, winner.id));
      const live = filing?.published && await this.reddit.comment(filing.published.id);
      if (!live || !filing || !recognizable(live, filing, winner.username)) {
        await this.store.change([key], ([current]) => ({
          result: undefined,
          writes: JSON.stringify(read(current)) === JSON.stringify(previous) ? [{ key, value: { offset: 0 } }] : [],
        }));
        previous = await this.store.get<Issue>(key);
      }
    }
    if (!previous?.done) {
      const offset = previous?.offset ?? 0;
      const rows = await this.store.range(indexKey(day), offset, offset + 19);
      const candidates = await Promise.all(rows.map(async ({ member }) => {
        const [filing, profile] = await Promise.all([
          this.store.get<Filing>(filingKey(day, member)), this.store.get<Profile>(profileKey(member)),
        ]);
        if (!filing?.published) return;
        const live = await this.reddit.comment(filing.published.id);
        if (!live || !recognizable(live, filing, profile?.name)) return;
        return { day, id: member, shot: filing.shot, angle: filing.angle, username: live.username, votes: live.score, at: live.at, commentId: live.id, url: live.url };
      }));
      const best = [previous?.best, ...candidates].filter((value): value is Scoop => !!value)
        .sort((a, b) => b.votes - a.votes || a.at - b.at || a.commentId.localeCompare(b.commentId))[0];
      const done = rows.length < 20;
      const issue: Issue = { offset: offset + rows.length, best, ...(done ? { done: true, observedAt: this.clock().getTime() } : {}) };
      await this.store.change([key], ([current]) => ({
        result: undefined,
        writes: JSON.stringify(read(current)) === JSON.stringify(previous) ? [{ key, value: issue }] : [],
      }));
    }
    if (!forceEligibility) await this.awardLeaders(day);
  }

  private async awardLeaders(day: string) {
    const [top] = await this.store.range(boardKey(day), 0, 0, { reverse: true });
    if (!top) return;
    const tied = await this.store.range(boardKey(day), top.score, top.score, { byScore: true });
    for (const { member } of tied) {
      const key = `award:${day}:${member}`;
      const account = await this.store.get<Profile>(profileKey(member));
      if (!account) continue;
      const token = this.clock().getTime();
      const proceed = await this.store.change([key], ([value]) => {
        const state = read<{ applied?: boolean; at: number }>(value);
        if (state?.applied || (state && state.at > token - 10 * 60_000)) return { result: false };
        return { result: true, writes: [{ key, value: { at: token } }] };
      });
      if (!proceed) continue;
      const result = await this.reddit.award(account.name).catch(() => 'pending');
      await this.store.change([key], ([value]) => ({
        result: undefined,
        writes: read<{ at: number }>(value)?.at === token
          ? [{ key, value: { at: result === 'pending' ? 0 : token, applied: result !== 'pending', result } }] : [],
      }));
    }
  }
}
