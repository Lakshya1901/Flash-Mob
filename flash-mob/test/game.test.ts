import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalReddit } from '../scripts/local-reddit.ts';
import { Newsroom } from '../src/server/community.ts';
import { Daily, type Viewer } from '../src/server/daily.ts';
import { MemoryStore } from '../src/server/store.ts';
import { dayAt, demoDay, edition, evaluate, grade, moment, reference, validateExposure, type Exposure } from '../src/shared/roll.ts';

const deck = edition(demoDay);
const today = (name: string): Viewer => ({ id: 't2_' + name, username: name, subreddit: 'FlashClub' });
const nominal = (day: string) => edition(day).shots.map((shot) => reference(shot));
const date = (day: string, time = '19:00') => new Date(day + 'T' + time + ':00Z');

test('366 deterministic editions rotate four venues with twelve cast, eight gags and fair two-act rolls', () => {
  const venues = new Set<number>(), cast = new Set<number>(), gags = new Set<number>(), twists = new Set<string>();
  for (let i = 0; i < 366; i++) {
    const day = dayAt(i, demoDay);
    const next = edition(day);
    assert.deepEqual(edition(day), next);
    assert.equal(venues.size < 4 || next.venue === i % 4, true);
    venues.add(next.venue);
    assert.equal(new Set(next.shots.map((shot) => shot.gag)).size, 3);
    let score = 0;
    for (const [slot, shot] of next.shots.entries()) {
      assert.equal(shot.duration, (12 + slot) * 60);
      gags.add(shot.gag);
      shot.company.forEach((actor) => cast.add(actor));
      cast.add(shot.actor);
      twists.add(shot.twist);
      assert.equal(new Set([shot.actor, ...shot.company]).size, 4);
      const windows = shot.windows.map(([lo, hi], index) => {
        assert.ok(hi - lo >= 90 && hi - lo <= 120 && hi < shot.duration);
        for (let tick = lo; tick < hi; tick++) {
          assert.equal(moment(shot, tick).act, true);
          assert.equal(moment(shot, tick).blocked, false);
        }
        const result = evaluate(shot, reference(shot, index));
        assert.equal(result.reason, 'caught');
        return result.score;
      });
      score += Math.min(...windows);
    }
    assert.equal(grade(score), 'S');
  }
  assert.deepEqual([venues.size, cast.size, gags.size, twists.size], [4, 12, 8, 5]);
});

test('flash, occlusion, focusing, reverse, historical ducking and timeout produce distinct verdicts', () => {
  const [clear, dim, shy] = deck.shots;
  const clearTrace = reference(clear);
  assert.equal(evaluate(clear, { ...clearTrace, tick: clear.windows[0][0] + 2 }).reason, 'focus');
  assert.equal(evaluate(clear, clearTrace).score, 100);
  const dimTrace = reference(dim);
  assert.equal(evaluate(dim, { ...dimTrace, commands: dimTrace.commands.filter((cmd) => cmd[1] !== 'flash') }).reason, 'dim');
  assert.equal(evaluate(dim, dimTrace).reason, 'caught');
  const reverse = reference(shy);
  assert.equal(evaluate(shy, { ...reverse, commands: reverse.commands.filter((cmd) => cmd[1] !== 'flip') }).reason, 'lens');
  const commands: Exposure['commands'] = [...reverse.commands, [0, 'flash', 1], [shy.windows[0][0] - 6, 'flash', 0]];
  assert.equal(evaluate(shy, { ...reverse, commands }).reason, 'shy');
  assert.equal(evaluate(shy, { ...reference(shy, 1), commands }).reason, 'caught');
  const crossing = { ...clear, twist: 'crossing' as const };
  assert.equal(evaluate(crossing, { ...clearTrace, tick: clear.windows[0][0] - 8 }).reason, 'blocked');
  assert.equal(evaluate(clear, { tick: clear.duration, commands: [], timeout: true }).score, 0);
  assert.equal(evaluate(clear, { ...clearTrace, commands: [[0, 'pan', -1000]] }).score <= 25, true);
});

test('trace validator rejects bad deadlines, fabricated actions, repeated kinds and unsorted input', () => {
  const [shot] = deck.shots;
  assert.ok(validateExposure(shot, reference(shot)));
  for (const trace of [
    { tick: shot.duration, commands: [] }, { tick: 1, commands: [], timeout: true },
    { tick: 10, commands: [[3, 'pan', 0], [3, 'pan', 1]] },
    { tick: 10, commands: [[4, 'pan', 0], [3, 'flash', 1]] },
    { tick: 10, commands: [[11, 'flip', 1]] }, { tick: 10, commands: [[3, 'pan', -1001]] },
    { tick: 10, commands: [[3, 'flash', 3]] }, { tick: 10, commands: [[]] },
  ]) assert.equal(validateExposure(shot, trace), undefined);
});

test('official start, checkpoint, restore, rollover grace and tie ranking are idempotent', async () => {
  let now = date(demoDay);
  const daily = new Daily(new MemoryStore(), () => now);
  const cat = today('Cat'), owl = today('Owl');
  const [original, retry] = await Promise.all([daily.start(cat), daily.start(cat)]);
  assert.equal(original.id, retry.id);
  const shots = nominal(demoDay);
  await daily.checkpoint(cat, { ...original, shots: shots.slice(0, 2) });
  assert.equal((await daily.start(cat)).shots.length, 2);
  await assert.rejects(daily.checkpoint(cat, { ...original, shots: [shots[0]] }), /newer photos/i);
  const entry = await daily.start(owl);
  await daily.checkpoint(owl, { ...entry, shots });
  now = date(dayAt(1, demoDay), '00:03');
  const newDay = await daily.start(cat);
  assert.notEqual(newDay.id, original.id);
  await daily.checkpoint(cat, { ...newDay, shots: nominal(newDay.day) });
  const result = await daily.checkpoint(cat, { ...original, shots });
  now = date(newDay.day, '00:31');
  assert.deepEqual(await daily.checkpoint(cat, { ...original, shots }), result);
  assert.equal((await daily.bootstrap(cat, { status: 'sample' })).streak, 2);
  assert.deepEqual(await daily.standing(demoDay, 300), { players: 2, percentile: 0, rank: 1 });
  assert.equal((await daily.board(demoDay)).length, 2);
  assert.equal((await daily.bootstrap(cat, { status: 'sample' })).archive.length, 5);
});

test('one spoiler-wrapped comment per roll, selected photo wins by votes, moderation reselects, flair follows score', async () => {
  let now = date(demoDay);
  const store = new MemoryStore();
  const daily = new Daily(store, () => now);
  const reddit = new LocalReddit(() => now);
  const newsroom = new Newsroom(store, reddit, () => now);
  const top = today('Top'), votes = today('Votes'), removed = today('Removed');
  for (const [i, viewer] of [top, votes, removed].entries()) {
    const run = await daily.start(viewer);
    const shots = nominal(demoDay).map((value, index) => i && index === 2 ? { tick: deck.shots[2].duration, commands: [], timeout: true } : value);
    await daily.checkpoint(viewer, { ...run, shots });
    const reply = await newsroom.publish(viewer, demoDay, i === 0 ? 0 : 1);
    const stored = reddit.comments.get(reply.id)!;
    stored.score = [3, 8, 13][i];
    assert.equal(stored.parent, 't3_flashdesk');
    assert.match(stored.body, />!.+!<\n/);
    assert.deepEqual(await newsroom.publish(viewer, demoDay, 2), reply);
  }
  assert.equal(reddit.comments.size, 3);
  now = date(dayAt(1, demoDay), '00:02');
  assert.deepEqual(await newsroom.frontPage(), { status: 'closing' });
  await newsroom.close();
  assert.equal(reddit.awarded.size, 0);
  now = date(dayAt(1, demoDay), '00:22');
  await newsroom.close();
  const first = await newsroom.frontPage();
  assert.equal(first.status, 'winner');
  if (first.status === 'winner') assert.equal(first.username, 'Removed');
  reddit.comments.get('t1_flash3')!.excluded = true;
  await newsroom.close(undefined, true);
  const second = await newsroom.frontPage();
  assert.equal(second.status, 'winner');
  if (second.status === 'winner') {
    assert.equal(second.username, 'Votes');
    assert.equal(second.shot, 1);
    assert.deepEqual(second.exposure, nominal(demoDay)[1]);
  }
  assert.deepEqual([...reddit.awarded], ['Top']);
});

test('the newsroom resumes a paged tally from its saved offset and freezes the observed vote count', async () => {
  let now = date(demoDay);
  const store = new MemoryStore();
  const daily = new Daily(store, () => now);
  const reddit = new LocalReddit(() => now);
  const newsroom = new Newsroom(store, reddit, () => now);
  for (let i = 0; i < 21; i++) {
    const viewer = today('Reporter' + i);
    const roll = await daily.start(viewer);
    await daily.checkpoint(viewer, { ...roll, shots: nominal(demoDay) });
    const result = await newsroom.publish(viewer, demoDay, 0);
    reddit.comments.get(result.id)!.score = i;
  }
  now = date(dayAt(1, demoDay), '00:30');
  await newsroom.close(undefined, true);
  assert.deepEqual(await newsroom.frontPage(), { status: 'closing' });
  await newsroom.close(undefined, true);
  const last = await newsroom.frontPage();
  assert.equal(last.status === 'winner' && last.username, 'Reporter20');
  reddit.comments.get('t1_flash1')!.score = 500;
  await newsroom.close(undefined, true);
  assert.deepEqual(await newsroom.frontPage(), last);
});
