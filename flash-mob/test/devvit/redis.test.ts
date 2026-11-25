import { createDevvitTest } from '@devvit/test/server/vitest';
import { expect } from 'vitest';
import { Daily } from '../../src/server/daily.ts';
import { RedisStore } from '../../src/server/redis.ts';
import { demoDay, edition, reference } from '../../src/shared/roll.ts';

const test = createDevvitTest({ username: 'sdk_photographer', subredditName: 'flashlab' });

test('the SDK Redis adapter commits a roll, player data and a sorted-set score together', async ({ userId, username, subredditName }) => {
  const store = new RedisStore();
  const desk = new Daily(store, () => new Date(demoDay + 'T20:00:00Z'));
  const viewer = { id: userId, username, subreddit: subredditName };
  const roll = await desk.start(viewer);
  expect((await desk.start(viewer)).id).toBe(roll.id);
  const shots = edition(demoDay).shots.map((shot) => reference(shot));
  await desk.checkpoint(viewer, { ...roll, shots: shots.slice(0, 2) });
  const saved = await desk.checkpoint(viewer, { ...roll, shots });
  const state = await desk.bootstrap(viewer, { status: 'sample' });
  expect(saved.result?.score).toBe(300);
  expect(state.best).toBe(300);
  expect(state.streak).toBe(1);
  expect(state.board).toEqual([{ rank: 1, name: username, score: 300 }]);
  expect((await desk.checkpoint(viewer, { ...roll, shots })).id).toBe(roll.id);
});
