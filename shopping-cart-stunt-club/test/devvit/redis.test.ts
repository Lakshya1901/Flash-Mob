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
