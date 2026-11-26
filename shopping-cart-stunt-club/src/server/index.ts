import { getRequestListener } from '@hono/node-server';
import { context, createServer, getServerPort, reddit } from '@devvit/web/server';
import { cargoInfo } from '../shared/physics.ts';
import { parseCustom } from '../shared/course.ts';
import { GameError } from './daily.ts';
import { routes, type Actions } from './routes.ts';
import { RedisStore } from './redis.ts';

const store = new RedisStore();
const actions: Actions = {
  share: async (text, user) => {
    const parent = user.post ? user.postId : await store.get<string>('hub');
    if (!parent) throw new GameError('A moderator must create the Stunt Club hub before you can share.', 409);
    const comment = await reddit.submitComment({ id: parent as `t3_${string}`, text, runAs: 'USER' });
    return { id: comment.id, url: comment.permalink };
  },
  find: async (text, user) => {
    const parent = user.post ? user.postId : await store.get<string>('hub');
    if (!parent) return;
    const comments = await reddit.getCommentsByUser({ username: user.username, limit: 25, sort: 'new' }).all();
    const match = comments.find((comment) => comment.parentId === parent && comment.body.trim() === text.trim() && !comment.removed);
    return match && { id: match.id, url: match.permalink };
  },
  publish: async (course, user, trial, score) => {
    const detail = `${cargoInfo[course.cargo].name} · Ramp ${course.ramp + 1} · Wind ${course.wind > 0 ? '+' : ''}${course.wind}`;
    const post = await reddit.submitCustomPost({ subredditName: user.subreddit,
      title: score !== undefined ? `Beat my ${score.toLocaleString('en-US')} | ${detail}` : `Shopping Cart Stunt Club | ${detail}`, runAs: 'USER', postData: { stunt: course, author: user.username, ...(trial && { trial }) },
      userGeneratedContent: { text: `A playable shopping-cart stunt made by u/${user.username}. ${detail}.` },
      textFallback: { text: detail },
    });
    return { id: post.id, url: post.permalink };
  },
  join: () => reddit.subscribeToCurrentSubreddit(),
};

const app = routes({ store, actions, clock: () => new Date(), viewer: async () => ({
  id: context.userId ?? '', username: context.userId ? context.username ?? await reddit.getCurrentUsername() ?? '' : '',
  subreddit: context.subredditName ?? 'Stunt Club', postId: context.postId, post: parseCustom(context.postData?.stunt), trial: context.postData?.trial,
  author: typeof context.postData?.author === 'string' ? context.postData.author : undefined,
}) });

app.post('/internal/hub', async (c) => {
  const existing = await store.get<string>('hub');
  if (existing) return c.json({ toast: 'The Stunt Club hub already exists.' });
  const subredditName = context.subredditName;
  if (!subredditName) return c.json({ toast: 'Open this menu in the installed subreddit.' }, 400);
  const post = await reddit.submitCustomPost({ subredditName, title: 'Shopping Cart Stunt Club | The Daily Jump' });
  await store.change(['hub'], ([current]) => ({
    result: undefined, writes: current ? [] : [{ key: 'hub', value: post.id }],
  }));
  await post.sticky(2);
  return c.json({ toast: 'Stunt Club hub created.', navigateTo: post.permalink });
});

createServer(getRequestListener(app.fetch)).listen(getServerPort());
