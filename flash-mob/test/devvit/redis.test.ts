import { redis } from '@devvit/web/server';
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

test('the SDK counts score boundaries without downloading the tied leaderboard', async () => {
  const store = new RedisStore();
  const key = 'boundary-test';
  expect(await store.scoreCounts(key, 5)).toEqual({ count: 0, below: 0, above: 0 });
  await redis.zAdd(key, { member: 'single', score: 5 });
  expect(await store.scoreCounts(key, 5)).toEqual({ count: 1, below: 0, above: 0 });
  for (let batch = 0; batch < 10; batch++) {
    const entries = Array.from({ length: 1000 }, (_, i) => ({
      member: 'player-' + (batch * 1000 + i),
      score: batch,
    }));
    await redis.zAdd(key, ...entries);
  }
  expect(await store.scoreCounts(key, 5)).toEqual({ count: 10001, below: 5000, above: 4000 });
  expect(await store.scoreCounts(key, 0)).toEqual({ count: 10001, below: 0, above: 9001 });
  expect(await store.scoreCounts(key, 9)).toEqual({ count: 10001, below: 9001, above: 0 });
});
