import { Hono } from 'hono';
import { currentDay, Daily, GameError, profileKey, type Profile, type Viewer } from './daily.ts';
import { Newsroom, type RedditActions } from './community.ts';
import { dayAt, edition, parseCustomScoop } from '../shared/roll.ts';
import type { Store } from './store.ts';

type Runtime = { store: Store; reddit: RedditActions; viewer: () => Viewer | Promise<Viewer>; clock: () => Date };

export function routes({ store, reddit, viewer, clock }: Runtime) {
  const app = new Hono();
  const daily = new Daily(store, clock);
  const newsroom = new Newsroom(store, reddit, clock);

  app.onError((error, c) => {
    if (error instanceof GameError) return c.json({ error: error.message }, error.status as 400 | 401 | 404 | 409 | 413);
    if (error instanceof SyntaxError) return c.json({ error: 'Invalid request body.' }, 400);
    console.error(error);
    return c.json({ error: 'The photo desk is temporarily unavailable.' }, 503);
  });
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.get('/api/bootstrap', async (c) => {
    const user = await viewer();
    const [frontPage, threadUrl] = await Promise.all([newsroom.frontPage(), newsroom.threadUrl(user.subreddit)]);
    const data = await daily.bootstrap(user, frontPage);
    return c.json({ ...data, ...(threadUrl && { threadUrl }) });
  });
  app.post('/api/start', async (c) => c.json(await daily.start(await viewer())));
  app.post('/api/checkpoint', async (c) => {
    const data = await c.req.text();
    if (data.length > 32_768) throw new GameError('The roll trace is too long.', 413);
    const user = await viewer();
    const run = await daily.checkpoint(user, JSON.parse(data));
    return c.json({ run, ...(run.result && {
      standing: await daily.standing(run.day, run.result.score),
      streak: (await daily.bootstrap(user, { status: 'sample' })).streak,
    }) });
  });
  app.post('/api/publish', async (c) => {
    const { day, shot, angle } = await c.req.json<{ day: string; shot: number; angle?: number }>();
    return c.json(await newsroom.publish(await viewer(), day, shot, angle));
  });
  app.post('/api/custom', async (c) => {
    const user = await viewer();
    if (!user.id) throw new GameError('Sign in to stage a scoop post.', 401);
    const body = await c.req.json<unknown>();
    const spec = parseCustomScoop(body);
    if (!spec) throw new GameError('Choose a valid venue, gag, and lens rule.');
    if (!reddit.publishPost) throw new GameError('Custom post publishing is not configured.', 409);
    return c.json(await reddit.publishPost(spec, user));
  });
  app.post('/api/join', async (c) => {
    const user = await viewer();
    if (!user.id) throw new GameError('Sign in to join this community.', 401);
    await reddit.join(user);
    return c.json({ joined: true });
  });
  app.get('/api/standings', async (c) => c.json(await daily.board(currentDay(clock()))));
  app.get('/api/scoops', async (c) => {
    const user = await viewer();
    const rawDay = c.req.query('day');
    const day = rawDay && /^\d{4}-\d{2}-\d{2}$/.test(rawDay) ? rawDay : currentDay(clock());
    const [scoops, threadUrl] = await Promise.all([newsroom.scoops(day), newsroom.threadUrl(user.subreddit)]);
    return c.json({ day, edition: edition(day).number, scoops, ...(threadUrl && { threadUrl }) });
  });
  app.post('/internal/close-edition', async (c) => {
    await newsroom.close();
    return c.json({ closed: true });
  });
  app.post('/internal/eligibility', async (c) => {
    await newsroom.close(dayAt(-1, currentDay(clock())), true);
    return c.json({ checked: true });
  });
  app.post('/api/delete-my-stats', async (c) => {
    const user = await viewer();
    if (!user.id) throw new GameError('Sign in to reset your statistics.', 401);
    // Keep the current allowance and any published receipt intact. They prevent repeated official runs and duplicate comments.
    const key = profileKey(user.id);
    await store.change([key], ([current]) => {
      const profile = current ? JSON.parse(current) as Profile : undefined;
      return { result: undefined, writes: [{ key, value: { days: [], best: 0, name: profile?.name ?? user.username } }] };
    });
    return c.json({ reset: true });
  });
  return app;
}
