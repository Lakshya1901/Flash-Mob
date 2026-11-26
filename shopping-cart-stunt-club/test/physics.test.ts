import assert from 'node:assert/strict';
import test from 'node:test';
import { custom, dayAt, demoDay, edition, parseCustom, reference } from '../src/shared/course.ts';
import { approachTicks, cargos, cherryPosition, create, geometry, replay, step, validTrace, type Event } from '../src/shared/physics.ts';
import { Daily, verifyTrial, type Viewer } from '../src/server/daily.ts';
import { MemoryStore } from '../src/server/store.ts';

const deck = edition(demoDay);
const crash: Event[] = [[1, 1]];
const driver = (username: string): Viewer => ({ id: 't2_' + username, username, subreddit: 'StuntClub' });

test('the original edition, 366 bank challenges and all 125 creator combinations have an unboosted three-star line', () => {
  const days = new Set<string>();
  for (let i = 0; i <= 366; i++) {
    const date = dayAt(i, demoDay);
    const plan = edition(date);
    const safe = reference(plan.course);
    assert.deepEqual(edition(date), plan);
    assert.ok(safe);
    if (plan.course.bank) {
      assert.ok(replay(plan.course, []).result!.stars <= 2);
      assert.ok(replay(plan.course, safe).state.banked);
    }
    const outcome = replay(plan.course, safe);
    assert.equal(outcome.result?.stars, 3);
    assert.equal(outcome.state.boost, false);
    days.add(plan.course.cargo);
    if ((i + 1) % 5 === 0) {
      assert.equal(days.size, 5);
      days.clear();
    }
  }
  for (const cargo of cargos) for (let ramp = 0; ramp < 5; ramp++) for (let wind = -2; wind <= 2; wind++) {
    const course = custom(cargo, ramp, wind);
    assert.deepEqual(parseCustom(course), course);
    const safe = reference(course);
    assert.ok(safe, cargo + ' ramp ' + ramp + ' wind ' + wind);
    assert.equal(replay(course, safe).result?.stars, 3);
  }
});

test('cargo replay distinguishes wreck, empty basket, lost cherry and caught cherry', () => {
  const traces: Event[][] = [
    [[72, -1], [140, 0]], [[72, -1], [130, 0]], [[72, -1], [120, 0]], [[72, -1], [80, 0]],
  ];
  const outputs = traces.map((entries) => replay(deck.course, entries, true));
  assert.deepEqual(outputs.map(({ result }) => result?.stars), [0, 1, 2, 3]);
  assert.deepEqual(outputs.map(({ result }) => result?.reason), ['wreck', 'cargo', 'bonus', 'perfect']);
  assert.equal(outputs[2].state.cherryState, 'lost');
  assert.equal(outputs[3].state.cherryState, 'caught');
  assert.deepEqual(outputs[3], replay(deck.course, traces[3], true));
  assert.ok(outputs[3].poses.every(([tick]) => tick % 6 === 0 || tick === outputs[3].result?.tick));
  assert.equal(new Set(cargos.map((cargo) => {
    const { state } = replay(custom(cargo, 2, 1), [[75, -1], [99, 0]]);
    return [state.cargo.x, state.cargo.y, state.condition].join('/');
  })).size, 5);
});

test('lip boost rewards a fresh press and left rotates counter-clockwise', () => {
  const nearLip: Event[] = [[approachTicks - 4, -1], [approachTicks + 4, 0]];
  assert.equal(replay(deck.course, nearLip).state.boost, true);
  assert.equal(replay(deck.course, [[1, -1]]).state.boost, false);
  assert.equal(replay(deck.course, [[approachTicks + 1, 1]]).state.boost, false);
  const model = (side: 1 | -1) => {
    let state = create(deck.course);
    for (let i = 1; i <= 93; i++) state = step(state, deck.course, i > approachTicks ? side : 0);
    return state.angle;
  };
  assert.ok(model(-1) > model(1) + .4);
  let state = create(deck.course);
  for (let i = 0; i < 118; i++) state = step(state, deck.course, 0);
  assert.equal(state.cherryState, 'air');
  assert.ok(cherryPosition(state).y - state.cargo.y > 42);
  assert.ok(geometry(deck.course).center > 800);
});

test('ranked reservations and finish retries preserve quota, deduplicate a wreck and keep archives separate', async () => {
  let now = new Date(demoDay + 'T23:57:00Z');
  const desk = new Daily(new MemoryStore(), () => now);
  const player = driver('Pilot');
  const spectator = driver('Other');
  const [first, parallel] = await Promise.all([desk.start(player), desk.start(player)]);
  assert.equal(first.roll!.id, parallel.roll!.id);
  const terminal = replay(deck.course, crash).result!;
  const payload = { day: first.roll!.day, id: first.roll!.id, events: crash, tick: terminal.tick };
  await assert.rejects(desk.finish(player, { ...payload, tick: 1 }), /verified/);
  const results = await Promise.all([desk.finish(player, payload), desk.finish(player, payload)]);
  assert.deepEqual(results[0], results[1]);
  const peer = await desk.bootstrap(spectator);
  assert.equal(peer.remaining, 3);
  assert.equal(peer.ghosts[0].name, 'Pilot');
  assert.equal(peer.heat[0].count, 1);
  assert.equal((await desk.bootstrap(player)).ghosts.length, 0);
  const second = await desk.start(player);
  const secondTrace = reference(second.edition.course)!;
  const secondTick = replay(second.edition.course, secondTrace).result!.tick;
  await desk.finish(player, { id: second.roll!.id, day: demoDay, events: secondTrace, tick: secondTick });
  const third = await desk.start(player);
  assert.equal(third.remaining, 0);
  assert.equal((await desk.start(player)).roll?.id, third.roll?.id);
  await desk.finish(player, { id: third.roll!.id, day: demoDay, events: secondTrace, tick: secondTick });
  assert.equal((await desk.start(player)).roll, undefined);
  assert.equal((await desk.standings())[0].score, 3072);
  assert.equal((await desk.bootstrap(player)).archive.length, 5);
  const late = await desk.start(spectator);
  now = new Date(dayAt(1, demoDay) + 'T00:03:00Z');
  const settled = await desk.finish(spectator, { id: late.roll!.id, day: demoDay, events: secondTrace, tick: secondTick });
  assert.equal(settled.remaining, 2);
  assert.equal((await desk.bootstrap(spectator)).remaining, 3);
  assert.equal((await desk.start({ ...spectator, post: custom('bowl', 2, 1) })).roll, undefined);
});

test('trace and custom validation reject malformed or unbounded player data', () => {
  for (const input of [null, [[1, 1], [1, 0]], [[1, '1']], [[1.2, -1]], [[8000, 0]], [[1, 9]], [[5, 1], [4, 1]]]) {
    assert.equal(validTrace(input), undefined);
  }
  assert.deepEqual(validTrace([[1, -1], [75, 0]]), [[1, -1], [75, 0]]);
  assert.equal(parseCustom({ cargo: 'bowl', ramp: -1, wind: 1 }), undefined);
  assert.equal(parseCustom({ cargo: 'unrecognized', ramp: 1, wind: 1 }), undefined);
  assert.deepEqual(parseCustom({ cargo: 'bowl', ramp: 1, wind: 1, offset: 9999 }), custom('bowl', 1, 1));
});

test('a challenge uses the author’s full replay and ignores any supplied target score', () => {
  const course = custom('eggs', 3, -1);
  const events = reference(course)!;
  const { result, poses } = replay(course, events, true);
  const tick = result!.tick;
  const confirmed = verifyTrial(course, { events, tick, score: 999999 }, 'Author');
  assert.equal(confirmed?.challenge.score, result!.score);
  assert.deepEqual(confirmed?.challenge.ghost.poses, poses);
  assert.equal(verifyTrial(course, undefined, 'Author'), undefined);
  assert.equal(verifyTrial(course, { events, tick: tick - 1 }, 'Author'), undefined);
  assert.equal(verifyTrial(course, { events: [...events, [tick + 1, 1]], tick }, 'Author'), undefined);
});
