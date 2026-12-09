import { getRequestListener } from '@hono/node-server';
import { context, createServer, getServerPort, reddit, settings } from '@devvit/web/server';
import { routes } from './routes.ts';
import { RedisStore } from './redis.ts';
import { gags, lensRuleInfo, parseCustomScoop, venues } from '../shared/roll.ts';
import type { Comment, RedditActions } from './community.ts';

type RedditComment = Awaited<ReturnType<typeof reddit.getCommentById>>;

function commentRecord(comment: RedditComment): Comment {
  return { id: comment.id, url: comment.permalink, at: comment.createdAt.getTime(), username: comment.authorName,
    parent: comment.parentId, body: comment.body, score: comment.score, excluded: comment.removed || comment.spam ||
      !comment.authorName || comment.authorName === '[deleted]' || /^\[(removed|deleted)\]$/.test(comment.body) };
}

const store = new RedisStore();
const actions: RedditActions = {
  parent: () => store.get<string>('hub'),
  threadUrl: async (subreddit) => {
    const url = await store.get<string>('hubUrl');
    if (url) return url;
    const parent = await store.get<string>('hub');
    const sub = subreddit.replace(/^r\//, '').trim();
    return parent && sub && !sub.includes(' ') ? `https://www.reddit.com/r/${sub}/comments/${parent.replace(/^t3_/, '')}` : undefined;
  },
  submit: async (parent, body) => commentRecord(await reddit.submitComment({ id: parent as `t3_${string}`, text: body, runAs: 'USER' })),
  find: async ({ username }, parent, body) => {
    const comments = await reddit.getCommentsByUser({ username, limit: 30, sort: 'new' }).all();
    const found = comments.find((comment) => comment.parentId === parent && comment.body.trim() === body.trim());
    return found && commentRecord(found);
  },
  comment: async (id) => {
    try {
      return commentRecord(await reddit.getCommentById(id as `t1_${string}`));
    } catch (error) {
      if (error instanceof Error && /not found|404|does not exist/i.test(error.message)) return undefined;
      throw error;
    }
  },
  join: () => reddit.subscribeToCurrentSubreddit(),
  publishPost: async (spec, viewer) => {
    const detail = `${venues[spec.venue]} · ${gags[spec.gag].target} · ${lensRuleInfo[spec.lens].label}`;
    const post = await reddit.submitCustomPost({
      subredditName: viewer.subreddit,
      title: `Flash Mob Challenge | ${gags[spec.gag].headline} (${lensRuleInfo[spec.lens].label})`,
      runAs: 'USER',
      postData: { scoop: spec, author: viewer.username },
      userGeneratedContent: { text: `A playable 1-shot Flash Mob scoop staged by u/${viewer.username}: ${detail}.` },
      textFallback: { text: detail },
    });
    return { id: post.id, url: post.permalink, at: Date.now() };
  },
  award: async (username) => {
    const subreddit = context.subredditName;
    if (!subreddit) return 'pending';
    const template = await settings.get<string>('flairTemplate');
    if (!template) return 'pending';
    const [templates, user, app] = await Promise.all([
      reddit.getUserFlairTemplates(subreddit), reddit.getUserByUsername(username), reddit.getAppUser(),
    ]);
    const target = templates.find((row) => row.id === template);
    if (!target?.text || !user || !app) return 'pending';
    const [existing, mods] = await Promise.all([
      user.getUserFlairBySubreddit(subreddit), reddit.getModerators({ subredditName: subreddit, username: app.username, limit: 1 }).all(),
    ]);
    if (existing?.flairText === target.text) return 'already';
    if (!mods.some((mod) => mod.username.toLowerCase() === app.username.toLowerCase())) return 'pending';
    if (existing && (existing.flairText || existing.flairCssClass) && !await settings.get<boolean>('overwriteFlair')) return 'preserved';
    await reddit.setUserFlair({ subredditName: subreddit, username, flairTemplateId: template });
    const confirmed = await user.getUserFlairBySubreddit(subreddit);
    return confirmed?.flairText === target.text ? 'applied' : 'pending';
  },
};

const app = routes({
  store, reddit: actions, clock: () => new Date(),
  viewer: async () => ({
    id: context.userId ?? '',
    username: context.userId ? context.username ?? await reddit.getCurrentUsername() ?? '' : '',
    subreddit: context.subredditName ?? 'Flash Mob',
    postId: context.postId,
    post: parseCustomScoop(context.postData?.scoop),
    author: typeof context.postData?.author === 'string' ? context.postData.author : undefined,
  }),
});

app.post('/internal/hub', async (c) => {
  const existing = await store.get<string>('hub');
  if (existing) return c.json({ toast: 'The Flash Mob hub already exists.' });
  const subredditName = context.subredditName;
  if (!subredditName) return c.json({ toast: 'Open this menu in the installed subreddit.' }, 400);
  const post = await reddit.submitCustomPost({ subredditName, title: 'Flash Mob | The Daily Photo Desk' });
  await store.change(['hub', 'hubUrl'], ([current, currentUrl]) => ({
    result: undefined,
    writes: [
      ...(current ? [] : [{ key: 'hub', value: post.id }]),
      ...(currentUrl ? [] : [{ key: 'hubUrl', value: post.permalink }]),
    ],
  }));
  await post.sticky(2);
  return c.json({ toast: 'Flash Mob hub created.', navigateTo: post.permalink });
});

createServer(getRequestListener(app.fetch)).listen(getServerPort());
