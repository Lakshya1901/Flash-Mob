import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { custom, demoDay, edition } from '../src/shared/course.ts';
import { geometry, replay } from '../src/shared/physics.ts';
import type { Bootstrap, Finish } from '../src/shared/contracts.ts';

const artifacts = process.env.CART_EVIDENCE_DIR ?? 'evidence';
const external = process.env.CART_PREVIEW_BASE;
const server = external ? undefined : spawn(process.execPath, ['--import', 'tsx', 'scripts/local.ts', '0', demoDay], {
  env: { ...process.env, CART_TEST_CONTROLS: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const errors: string[] = [];
const url = external ?? await new Promise<string>((resolve, reject) => {
  server!.stdout!.on('data', (data) => {
    const base = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    if (base) resolve(base);
  });
  server!.once('error', reject);
  server!.once('exit', (code) => reject(new Error('Local stunt server exited ' + code)));
});

declare global { interface Window { stuntAudio: { resumes: number; suspends: number } } }
const take = (page: Page, name: string) => page.screenshot({ path: artifacts + '/' + name + '.png', animations: 'disabled' });
const control = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const ready = (page: Page) => page.locator('.stage[data-state=ready]').waitFor();
const active = (page: Page) => page.locator('.stage[data-state=active]').waitFor();
const result = (page: Page) => page.getByRole('heading', { name: /receipt/i }).waitFor();
const tick = (page: Page) => page.locator('.stage').getAttribute('data-tick').then(Number);

function watch(page: Page) {
  page.setDefaultTimeout(12_000);
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('ERR_INTERNET_DISCONNECTED') &&
        !message.text().includes('ERR_FAILED')) errors.push(message.text());
  });
}

async function call(page: Page, path: string, data?: object) {
  const reply = data === undefined ? await page.request.get(url + path) : await page.request.post(url + path, { data });
  assert.ok(reply.ok(), path + ' returned ' + reply.status() + ' ' + await reply.text());
  return reply.json();
}

async function layout(page: Page, selector: string) {
  const { width, height } = page.viewportSize()!;
  const bounds = await page.locator(selector).boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1,
    selector + ' clips at ' + width + '×' + height + ' ' + JSON.stringify(bounds));
  const scroll = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  assert.ok(scroll[0] <= width + 1 && scroll[1] <= height + 1, 'Page overflow: ' + scroll.join('×') + ' at ' + width + '×' + height);
}

function reach(page: Page, number: number) {
  return page.waitForFunction((goal) => Number(document.querySelector<HTMLElement>('.stage')!.dataset.tick) >= goal, number);
}

function finishedResponse(page: Page) {
  return page.waitForResponse((reply) => reply.url().includes('/api/finish') && reply.ok());
}

try {
  await mkdir(artifacts, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox'] });
  const mobile = await browser.newContext({ viewport: { width: 288, height: 272 }, hasTouch: true, isMobile: true });
  await mobile.addInitScript(() => {
    window.stuntAudio = { resumes: 0, suspends: 0 };
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function () { window.stuntAudio.resumes++; return resume.call(this); };
    const suspend = AudioContext.prototype.suspend;
    AudioContext.prototype.suspend = function () { window.stuntAudio.suspends++; return suspend.call(this); };
  });
  const page = await mobile.newPage();
  watch(page);
  await page.goto(url + '/preview.html?as=LocalPilot');
  await page.getByText(/DAY 25/).waitFor();
  assert.equal(await page.getByRole('button').count(), 1);
  await layout(page, '.post');
  await take(page, 'cart-inline');
  assert.equal(await page.evaluate(() => window.stuntAudio.resumes), 0);

  await control(page, 'Launch cart').tap();
  await page.setViewportSize({ width: 375, height: 667 });
  await ready(page);
  await layout(page, '.run-meta');
  await take(page, 'cart-ready');
  assert.equal(await page.evaluate(() => window.stuntAudio.resumes), 0);
  const first = finishedResponse(page);
  await control(page, 'Lean left').tap();
  await active(page);
  await control(page, 'Pause').click();
  await page.getByRole('dialog', { name: 'Stunt paused' }).waitFor();
  const frozen = await tick(page);
  await page.waitForTimeout(175);
  assert.equal(await tick(page), frozen);
  assert.ok(await page.evaluate(() => window.stuntAudio.suspends > 0));
  await control(page, 'Resume stunt').tap();
  await reach(page, 112);
  assert.equal(await page.locator('.stage').getAttribute('data-cherry'), 'air');
  await take(page, 'cart-apex');
  const initial = await first;
  const finished = await initial.json() as Finish;
  const recorded = initial.request().postDataJSON();
  const expected = replay(edition(demoDay).course, recorded.events).result;
  assert.deepEqual(finished.roll.result, expected);
  assert.equal(expected?.stars, 3);
  await layout(page, '.result-links');
  await take(page, 'cart-result');
  await control(page, 'Share to comments').tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Share to comments', exact: true }).tap();
  await control(page, 'Open score comment').waitFor();
  let state = await call(page, '/__test/community');
  assert.equal(state.comments.length, 1);
  assert.equal(state.comments[0].parent, 't3_stuntclub');
  assert.match(state.comments[0].text, /3\/3 stars/);
  await control(page, 'Join').tap();
  await control(page, 'Close dialog').tap();
  assert.deepEqual((await call(page, '/__test/community')).members, []);
  await control(page, 'Join').tap();
  await control(page, 'Confirm Join').tap();
  await control(page, 'Joined').waitFor();

  await control(page, 'Try again').tap();
  await ready(page);
  const box = await control(page, 'Lean right').boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const cdp = await mobile.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await active(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 85, y: y - 80 }] });
  await reach(page, 34);
  assert.equal(await page.locator('.stage').getAttribute('data-lean'), '1');
  await mobile.setOffline(true);
  await result(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
  assert.equal(await page.locator('#result-title').textContent(), 'Wipeout receipt');
  assert.ok(await control(page, 'Try again').isEnabled());
  await page.getByText(/Saved offline/).waitFor();
  await page.getByText(/Landing star missed.*level the wheels/).waitFor();
  await take(page, 'cart-wipeout');
  const peer = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  watch(peer);
  await peer.goto(url + '/game.html?as=SecondDriver');
  await ready(peer);
  await layout(peer, '.run-meta');
  const justBefore = await call(peer, '/api/bootstrap?as=SecondDriver') as Bootstrap;
  assert.equal(justBefore.ghosts[0].name, 'LocalPilot');
  assert.equal(justBefore.heat.length, 0);
  await page.bringToFront();
  await mobile.setOffline(false);
  await control(page, 'Share to comments').waitFor();
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('#share')!.disabled);
  const after = await call(peer, '/api/bootstrap?as=SecondDriver') as Bootstrap;
  assert.equal(after.heat[0].count, 1);
  assert.equal(after.ghosts[0].name, 'LocalPilot');

  await page.reload();
  await ready(page);
  await page.getByText(/1 ranked attempt left/).waitFor();
  const third = finishedResponse(page);
  await control(page, 'Lean left').tap();
  await active(page);
  await reach(page, 60);
  await page.keyboard.down('ArrowLeft');
  await page.locator('.stage[data-boost=true]').waitFor();
  await page.keyboard.up('ArrowLeft');
  await third;
  await control(page, 'Practice again').waitFor();
  assert.equal((await call(page, '/api/bootstrap?as=LocalPilot') as Bootstrap).remaining, 0);

  await control(page, 'Build a stunt').tap();
  await page.getByLabel('Cargo').selectOption('balloons');
  await page.getByLabel('Ramp').selectOption('4');
  await page.getByLabel('Wind').selectOption('-1');
  await take(page, 'cart-creator');
  await control(page, 'Test drive').tap();
  await ready(page);
  await page.getByText('Creator test drive · Unranked').waitFor();
  await control(page, 'Lean right').tap();
  await result(page);
  await control(page, 'Back to creator').tap();
  assert.equal(await page.getByLabel('Cargo').inputValue(), 'balloons');
  await page.getByLabel('Wind').selectOption('1');
  await control(page, 'Preview post').tap();
  await page.getByText(/Test drive it first/).waitFor();
  await control(page, 'Close dialog').tap();
  await control(page, 'Back to creator').tap();
  await page.getByLabel('Wind').selectOption('-1');
  await control(page, 'Preview post').tap();
  await page.getByText(/Drivers will race your ghost/).waitFor();
  await page.getByRole('dialog', { name: 'Preview playable stunt' }).waitFor();
  await control(page, 'Post playable stunt').tap();
  await control(page, 'Open playable stunt').waitFor();
  state = await call(page, '/__test/community');
  assert.equal(state.posts.length, 1);
  const expectedCourse = custom('balloons', 4, -1);
  assert.deepEqual(state.posts[0].course, expectedCourse);
  await peer.bringToFront();
  await peer.goto(url + state.posts[0].url + '&as=SecondDriver');
  await peer.getByText(/Beat u\/LocalPilot/).waitFor();
  await control(peer, 'Launch cart').tap();
  await ready(peer);
  await peer.getByText(/Race u\/LocalPilot/).waitFor();
  await peer.getByText(/Custom stunt by u\/LocalPilot/).waitFor();
  const reopened = await call(peer, '/api/bootstrap?as=SecondDriver&post=' + state.posts[0].id) as Bootstrap;
  assert.deepEqual(reopened.custom, expectedCourse);
  assert.ok(reopened.challenge);
  const authorRun = replay(expectedCourse, state.posts[0].trial.events, true);
  assert.equal(reopened.challenge.score, authorRun.result!.score);
  assert.deepEqual(reopened.challenge.ghost.poses, authorRun.poses);
  assert.equal(geometry(reopened.custom!).center, geometry(expectedCourse).center);
  await control(peer, 'Lean left').tap();
  await result(peer);
  await peer.locator('#rival-verdict').filter({ hasText: 'u/LocalPilot' }).waitFor();
  await take(peer, 'cart-rival-result');
  await control(peer, 'Reply to creator').tap();
  await control(peer, 'Close dialog').tap();
  assert.equal((await call(peer, '/__test/community')).comments.length, 1);
  await control(peer, 'Reply to creator').tap();
  const submitted = peer.waitForResponse(response => response.url().includes('/api/share') && response.ok());
  await control(peer, 'Share to comments').tap();
  const reply = await submitted;
  await control(peer, 'Open score comment').waitFor();
  assert.deepEqual(await call(peer, '/api/share?as=SecondDriver&post=' + state.posts[0].id, reply.request().postDataJSON()), await reply.json());
  const comments = (await call(peer, '/__test/community')).comments;
  assert.equal(comments.length, 2);
  assert.equal(comments[1].parent, state.posts[0].id);
  assert.equal(comments[1].username, 'SecondDriver');
  assert.equal((await call(peer, '/api/bootstrap?as=SecondDriver') as Bootstrap).remaining, 3);

  const legacy = await call(page, '/api/custom?as=LocalPilot', custom('eggs', 1, 0));
  await peer.goto(url + legacy.url + '&as=SecondDriver');
  await control(peer, 'Launch cart').tap();
  await ready(peer);
  const legacyDesk = await call(peer, '/api/bootstrap?as=SecondDriver&post=' + legacy.id) as Bootstrap;
  assert.deepEqual(legacyDesk.custom, custom('eggs', 1, 0));
  assert.equal(legacyDesk.challenge, undefined);
  await control(peer, 'Lean left').tap();
  await result(peer);
  assert.ok(await peer.locator('#rival-verdict').isHidden());
  assert.equal((await call(peer, '/api/bootstrap?as=SecondDriver') as Bootstrap).remaining, 3);

  await page.bringToFront();
  await control(page, 'Close dialog').tap();
  await control(page, 'Standings').tap();
  await page.getByText(/LocalPilot/).waitFor();
  await control(page, 'Close dialog').tap();
  await control(page, 'Archive').tap();
  await control(page, 'Open today').tap();
  await page.getByText('Practice · Unranked').waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await control(page, 'Lean left').tap();
  await active(page);
  await reach(page, 113);
  await take(page, 'cart-apex-390');
  await result(page);
  assert.equal((await call(page, '/api/bootstrap?as=LocalPilot') as Bootstrap).remaining, 0);

  const played: string[] = [];
  for (let n = 0; n < 5; n++) {
    await control(page, 'Archive').tap();
    await page.getByRole('button', { name: /^Play / }).nth(n).tap();
    await ready(page);
    const target = await page.locator('#goal').textContent();
    await control(page, 'Lean left').tap();
    await result(page);
    assert.equal(await control(page, 'Share to comments').isEnabled(), false);
    played.push(target!);
  }
  assert.equal(new Set(played).size, 5);

  const desktop = await browser.newPage({ viewport: { width: 920, height: 680 } });
  watch(desktop);
  await desktop.goto(url + '/game.html?as=DesktopDriver');
  await ready(desktop);
  await layout(desktop, '.run-meta');
  await take(desktop, 'cart-desktop');
  await desktop.setViewportSize({ width: 667, height: 375 });
  await layout(desktop, '.run-meta');
  await take(desktop, 'cart-landscape');
  await desktop.setViewportSize({ width: 375, height: 667 });
  await call(desktop, '/__test/clock', { date: '2026-11-26T01:00:00Z' });
  await desktop.goto(url + '/game.html?as=DesktopDriver');
  await ready(desktop);
  const current = await call(desktop, '/api/bootstrap?as=DesktopDriver') as Bootstrap;
  const bankKey = current.edition.course.bank === 1 ? 'ArrowRight' : 'ArrowLeft';
  await desktop.getByText(/Third star · Bank/).waitFor();
  await control(desktop, 'Lean left').click();
  await active(desktop);
  await desktop.getByText(/to bank/).waitFor();
  await desktop.keyboard.down(bankKey);
  await desktop.getByText(/Bank complete/).waitFor();
  await desktop.keyboard.up(bankKey);
  await take(desktop, 'cart-bank');
  await result(desktop);
  await control(desktop, 'Archive').click();
  await desktop.getByText(/Yesterday’s leader · u\/LocalPilot/).waitFor();
  await control(desktop, 'Race yesterday’s leader').click();
  await desktop.getByText(/Race u\/LocalPilot/).waitFor();
  await control(desktop, 'Lean left').click();
  await result(desktop);
  await desktop.locator('#rival-verdict').filter({ hasText: 'u/LocalPilot' }).waitFor();
  assert.equal((await call(desktop, '/api/bootstrap?as=DesktopDriver') as Bootstrap).remaining, 2);
  assert.deepEqual(errors, []);

  console.log('Chromium local · Edition 25 · ' + demoDay + ' UTC · ' + expected!.score + ' points · 3/3 stars');
  console.log('Passed 288 px inline entry, two portrait surfaces, landscape and desktop, touch capture, keyboard boost, pause/audio and verified replay.');
  console.log('Passed three ranked attempts, offline wipeout recovery, practice, five archived runs, second-player ghost/heat, share, Join and custom post reopen.');
} finally {
  await browser?.close();
  server?.kill();
}
