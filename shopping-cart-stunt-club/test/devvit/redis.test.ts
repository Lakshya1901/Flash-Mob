import { redis } from '@devvit/web/server';
import { createDevvitTest } from '@devvit/test/server/vitest';
import { expect } from 'vitest';
import { Daily } from '../../src/server/daily.ts';
import { RedisStore } from '../../src/server/redis.ts';
import { demoDay, reference } from '../../src/shared/course.ts';
import { replay } from '../../src/shared/physics.ts';

const test = createDevvitTest({ username: 'sdk_driver', subredditName: 'stuntlab' });

test('an official Redis finish commits ranking, record and a validated ghost exactly once', async ({ userId, username, subredditName }) => {
  const desk = new Daily(new RedisStore(), () => new Date(demoDay + 'T20:00:00Z'));
  const viewer = { id: userId, username, subreddit: subredditName };
  const { roll, edition } = await desk.start(viewer);
  const events = reference(edition.course)!;
  const result = replay(edition.course, events).result!;
  const input = { id: roll!.id, day: demoDay, tick: result.tick, events };
  const saved = await desk.finish(viewer, input);
  expect((await desk.finish(viewer, input)).roll.id).toEqual(roll!.id);
  expect(saved.roll.result).toEqual(result);
  expect(await desk.standings()).toEqual([{ name: username, score: result.score, rank: 1 }]);
  const second = await desk.bootstrap({ ...viewer, id: 't2_other', username: 'other' });
  expect(second.ghosts.map((row) => row.name)).toEqual([username]);
  expect(second.remaining).toBe(3);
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
