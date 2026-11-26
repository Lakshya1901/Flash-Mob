import { Hono } from 'hono';
import { parseCustom } from '../shared/course.ts';
import { cargoInfo, type Course } from '../shared/physics.ts';
import type { Receipt, Trial } from '../shared/contracts.ts';
import { currentDay, Daily, GameError, verifyTrial, type Viewer } from './daily.ts';
import { read, type Store } from './store.ts';

export interface Actions {
  share(text: string, viewer: Viewer): Promise<Receipt>;
  find(text: string, viewer: Viewer): Promise<Receipt | undefined>;
  publish(course: Course, viewer: Viewer, trial?: Trial, score?: number): Promise<Receipt>;
  join(viewer: Viewer): Promise<void>;
}
type Runtime = { store: Store; actions: Actions; viewer: () => Viewer | Promise<Viewer>; clock: () => Date };

export function routes({ store, actions, viewer, clock }: Runtime) {
  const app = new Hono();
  const daily = new Daily(store, clock);
  app.onError((error, c) => {
    if (error instanceof GameError) return c.json({ error: error.message }, error.status as 400 | 401 | 404 | 409 | 413);
    if (error instanceof SyntaxError) return c.json({ error: 'The request could not be read.' }, 400);
    console.error(error);
    return c.json({ error: 'The stunt desk is temporarily unavailable.' }, 503);
  });
  app.use('/api/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); });
  app.get('/api/bootstrap', async (c) => c.json(await daily.bootstrap(await viewer())));
  app.get('/api/standings', async (c) => c.json(await daily.standings()));
  app.post('/api/start', async (c) => c.json(await daily.start(await viewer())));
  app.post('/api/finish', async (c) => {
    const raw = await c.req.text();
    if (raw.length > 10_000) throw new GameError('This stunt trace is too large.', 413);
    return c.json(await daily.finish(await viewer(), JSON.parse(raw)));
  });
  async function scoreComment(user: Viewer, payload: { day?: string; id?: string; trial?: Trial }) {
    if (user.post && user.postId) {
      const checked = verifyTrial(user.post, payload.trial, user.username);
      if (!checked) throw new GameError('Finish this course before replying with a score.');
      const score = checked.challenge.score;
      const name = cargoInfo[user.post.cargo].name;
      return { key: `custom-reply:${user.postId}:${user.id}`,
        text: `**${name} · ${score.toLocaleString('en-US')} points** on this Stunt Club course.` };
    }
    const { day, id } = payload;
    if (day !== currentDay(clock()) || typeof id !== 'string') throw new GameError('This receipt is from a closed edition.');
    const roll = await daily.get(user, day, id);
    if (!roll?.result) throw new GameError('Finish the official stunt first.', 409);
    const key = `share:${id}:${user.id}`;
    const text = `**Shopping Cart Stunt Club · ${roll.result.score} points · ${roll.result.stars}/3 stars**\n\n${cargoInfo[roll.course.cargo].name} · ${day}\n\nStunt check ${id}.`;
    return { key, text };
  }

  app.post('/api/share', async (c) => {
    const user = await viewer();
    if (!user.id || (user.post && !user.postId)) throw new GameError('Sign in and open the stunt post to share a score.', 401);
    const raw = await c.req.text();
    if (raw.length > 10_000) throw new GameError('This stunt trace is too large.', 413);
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== 'object') throw new GameError('A stunt receipt is required.');
    const target = await scoreComment(user, payload);
    const key = target.key;
    const { saved, fresh, text } = await store.change<{ saved?: Receipt; fresh: boolean; text: string }>([key], ([value]) => {
      const prior = read<{ receipt?: Receipt; text?: string }>(value);
      if (prior) return { result: { saved: prior.receipt, fresh: false, text: prior.text ?? target.text } };
      return { result: { fresh: true, text: target.text }, writes: [{ key, value: { sending: true, text: target.text } }] };
    });
    if (saved) return c.json(saved);
    let receipt = await actions.find(text, user).catch(() => undefined);
    if (!receipt && fresh) {
      try { receipt = await actions.share(text, user); }
      catch (error) {
        if (error instanceof GameError) {
          await store.change([key], () => ({ result: undefined, writes: [{ key, value: null }] }));
          throw error;
        }
        receipt = await actions.find(text, user).catch(() => undefined);
      }
    }
    if (!receipt) throw new GameError('The post hasn’t confirmed your reply. Check again from this receipt.', 409);
    const accepted = receipt;
    await store.change([key], () => ({ result: undefined, writes: [{ key, value: { receipt: accepted } }] }));
    return c.json(accepted);
  });
  app.post('/api/custom', async (c) => {
    const user = await viewer();
    if (!user.id || user.post || !(await daily.bootstrap(user)).unlocked) {
      throw new GameError('Finish a ranked stunt in the daily hub to unlock the creator.', 401);
    }
    const raw = await c.req.text();
    if (raw.length > 10_000) throw new GameError('This course trace is too large.', 413);
    const data = JSON.parse(raw);
    const course = parseCustom(data);
    if (!course) throw new GameError('Pick a cargo, ramp and wind from the options.');
    const checked = verifyTrial(course, data.trial, user.username);
    if (data.trial !== undefined && !checked) throw new GameError('Test drive this course again to set a target.');
    return c.json(await actions.publish(course, user, checked?.trial, checked?.challenge.score));
  });
  app.post('/api/join', async (c) => {
    const user = await viewer();
    if (!user.id) throw new GameError('Sign in to join the club.', 401);
    await actions.join(user);
    return c.json({ joined: true });
  });
  return app;
}
