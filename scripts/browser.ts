import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, type Page } from 'playwright-core';
import { dayAt, demoDay, edition, fps, moment, reference } from '../src/shared/roll.ts';
import { bonusLevels } from '../src/shared/levels.ts';
import type { Bootstrap, Run } from '../src/shared/contracts.ts';

const evidence = process.env.FLASH_EVIDENCE_DIR ?? 'test/screenshots';
const plan = edition(demoDay);
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/local.ts', '0', demoDay], {
  env: { ...process.env, FLASH_TEST_CONTROLS: '1' }, stdio: ['ignore', 'pipe', 'inherit'],
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
const errors: string[] = [];
const endpoint = await new Promise<string>((resolve, reject) => {
  server.stdout.on('data', (data) => {
    const found = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/);
    if (found) resolve(found[0]);
  });
  server.once('error', reject);
  server.once('exit', (code) => reject(new Error('Local server exited ' + code)));
});
const controls = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
type Audit = { capture: string[]; resume: number; suspend: number };
declare global { interface Window { audit: Audit } }
const copies = (page: Page) => page.evaluate(() => window.audit.capture);
const frame = (page: Page) => page.locator('.camera');
const ready = (page: Page) => page.locator('.camera[data-stage=ready]').waitFor();
const print = (page: Page) => page.locator('.camera[data-stage=print]').waitFor();
const visibleClock = (page: Page) => frame(page).getAttribute('data-tick').then(Number);
const photo = (page: Page, css: string) => page.locator(css).evaluate((node) => (node as HTMLCanvasElement).toDataURL());
const start = (page: Page) => controls(page, 'Start roll').click();

async function layout(page: Page, selector: string) {
  const { width, height } = page.viewportSize()!;
  const bounds = await page.locator(selector).boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1,
    selector + ' clips at ' + width + '×' + height + ': ' + JSON.stringify(bounds));
  const scroll = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  assert.ok(scroll[0] <= width + 1 && scroll[1] <= height + 1, 'Page overflow: ' + scroll.join('×') + ' at ' + width + '×' + height);
}

async function touchAim(page: Page, targetX: number, targetY = 0) {
  const view = await page.locator('.world').boundingBox();
  assert.ok(view);
  const pan = Number(await frame(page).getAttribute('data-pan'));
  const panY = Number(await frame(page).getAttribute('data-pan-y'));
  const zoom = await frame(page).getAttribute('data-zoom') === 'true';
  const sensitivity = 1263 / (zoom ? 1.52 : 1);
  const dx = (pan - targetX) / sensitivity * view.width;
  const dy = (panY - targetY) / (sensitivity * 0.72) * view.height;
  const start = { x: view.x + view.width * 0.5, y: view.y + view.height * 0.55 };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x + dx, y: start.y + dy }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } finally { await cdp.detach(); }
}

async function captured(page: Page, index: number) {
  const [lo, hi] = plan.shots[index].windows[0];
  const peak = Math.floor((lo + hi) / 2);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 2_000));
  try {
    const advanceTo = async (tick: number) => page.clock.runFor(Math.max(1, Math.ceil((tick - await visibleClock(page)) * 1000 / fps)));
    await advanceTo(lo - 24);
    const pose = moment(plan.shots[index], peak);
    await touchAim(page, pose.target + (index === 0 ? 30 : 0), pose.targetY);
    await advanceTo(peak + 2);
    assert.equal(await page.locator('#lock-text').textContent(), 'Peak moment', 'Assignment ' + (index + 1) + ', tick ' + await visibleClock(page));
    if (index === 0) await page.screenshot({ path: evidence + '/flash-lock.png', animations: 'disabled' });
    if (index === 2) await page.screenshot({ path: evidence + '/flash-zoom.png', animations: 'disabled' });
    await controls(page, 'Take photo').focus();
    await page.keyboard.press('Space');
  } finally { await page.clock.resume(); }
  const keep = controls(page, /^Keep best · \d+ pts$/);
  if (index === 0) {
    await keep.waitFor();
    assert.equal(await page.locator('#burst-left').textContent(), '1 FRAME');
    assert.ok(Number((await keep.textContent())?.match(/\d+/)?.[0]) >= 82);
    assert.equal((await localCall(page, '/api/bootstrap') as Bootstrap).run?.shots.length, 0);
    await page.screenshot({ path: evidence + '/flash-keep-frame.png', animations: 'disabled' });
  }
  if (await keep.isVisible()) await keep.click();
  await print(page);
}

async function localCall(page: Page, path: string, data?: unknown) {
  const url = endpoint + path;
  const response = data === undefined ? await page.request.get(url) : await page.request.post(url, { data: data as object });
  assert.ok(response.ok(), path + ' returned ' + response.status() + ' ' + await response.text());
  return response.json();
}

try {
  await mkdir(evidence, { recursive: true });
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium',
    args: ['--no-sandbox'] });
  const mobile = await browser.newContext({ viewport: { width: 288, height: 272 }, hasTouch: true, isMobile: true });
  await mobile.addInitScript(() => {
    const audit: Audit = { capture: [], resume: 0, suspend: 0 };
    window.audit = audit;
    const native = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, source: CanvasImageSource, ...args: number[]) {
      if (source instanceof HTMLCanvasElement && source.matches('.world')) audit.capture.push(source.toDataURL());
      return Reflect.apply(native, this, [source, ...args]);
    } as typeof native;
    const resume = AudioContext.prototype.resume;
    AudioContext.prototype.resume = function () { audit.resume++; return resume.call(this); };
    const suspend = AudioContext.prototype.suspend;
    AudioContext.prototype.suspend = function () { audit.suspend++; return suspend.call(this); };
  });
  const page = await mobile.newPage();
  await page.clock.install();
  const watch = (page: Page) => {
    page.setDefaultTimeout(12_000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error' && !message.text().includes('ERR_INTERNET_DISCONNECTED') &&
        !message.text().includes('ERR_FAILED')) errors.push(message.text());
    });
  };
  const novice = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  watch(novice);
  await novice.goto(endpoint + '/game.html?as=NewPhotographer');
  await ready(novice);
  await novice.setViewportSize({ width: 667, height: 375 });
  const readyBox = await novice.locator('.ready-card').boundingBox();
  const viewBox = await novice.locator('.aperture').boundingBox();
  assert.ok(readyBox && viewBox && readyBox.y >= viewBox.y);
  assert.equal(await novice.locator('.ready-card').evaluate((card) => card.scrollHeight <= card.clientHeight + 1), true);
  await novice.setViewportSize({ width: 375, height: 667 });
  await controls(novice, 'Practice a shot').tap();
  await controls(novice, 'Take photo').tap();
  await novice.getByText(/clue is right of center/).waitFor();
  await controls(novice, 'Try the practice shot again').tap();
  await touchAim(novice, 310, -20);
  await novice.getByText('Shoot now', { exact: true }).waitFor();
  await novice.screenshot({ path: evidence + '/flash-practice.png', animations: 'disabled' });
  await controls(novice, 'Take photo').tap();
  await novice.getByText(/Sharp shot!/).waitFor();
  await controls(novice, 'Back to today’s roll').tap();
  await ready(novice);
  assert.equal((await localCall(novice, '/api/bootstrap') as Bootstrap).run, undefined);
  await start(novice);
  await novice.locator('[data-stage=active]').waitFor();
  assert.equal((await localCall(novice, '/api/bootstrap') as Bootstrap).run?.shots.length, 0);
  await novice.close();

  watch(page);
  await page.goto(endpoint + '/preview.html?as=LocalPilot');
  await page.getByText(/ED. 25/).waitFor();
  await page.getByText(/Editor’s sample/).waitFor();
  assert.equal(await page.getByRole('button').count(), 1);
  await layout(page, '.front');
  await page.screenshot({ path: evidence + '/flash-inline.png', animations: 'disabled' });
  assert.equal(await page.evaluate(() => window.audit.resume), 0);
  await controls(page, /Open viewfinder/).tap();
  await page.setViewportSize({ width: 375, height: 667 });
  await ready(page);
  await layout(page, '.film-strip');
  await page.screenshot({ path: evidence + '/flash-ready.png', animations: 'disabled' });
  assert.equal(await page.evaluate(() => window.audit.resume), 0);

  await start(page);
  assert.equal(await page.locator('#cue').isHidden(), true);
  await controls(page, 'Mute audio').tap();
  assert.equal(await controls(page, 'Unmute audio').getAttribute('aria-pressed'), 'true');
  assert.ok(await page.evaluate(() => window.audit.suspend > 0));
  const firstPose = moment(plan.shots[0], Math.floor((plan.shots[0].windows[0][0] + plan.shots[0].windows[0][1]) / 2));
  await touchAim(page, firstPose.target, firstPose.targetY);
  assert.equal(await page.locator('#tip').isHidden(), true);
  await controls(page, 'Pause').click();
  await page.getByRole('dialog', { name: 'Viewfinder paused' }).waitFor();
  const pausedAt = await visibleClock(page);
  await page.waitForTimeout(230);
  assert.equal(await visibleClock(page), pausedAt);
  await controls(page, 'Resume viewfinder').tap();
  // Fire an early burst frame to confirm non-blocking burst feedback before nailing the scoop!
  await controls(page, 'Take photo').tap();
  await page.getByText(/2 left/).waitFor();
  assert.equal(await controls(page, /^Keep best/).isVisible(), true);
  await captured(page, 0);
  assert.match(await page.locator('#print-caption').textContent() ?? '', /Count Vale/);
  const first = (await copies(page)).at(-1)!;
  assert.equal(await photo(page, '#developing canvas'), first);
  await writeFile(evidence + '/flash-bouquet-exposure.png', Buffer.from(first.split(',')[1], 'base64'));
  await controls(page, /Next assignment/).tap();
  await controls(page, 'Arm flash').tap();
  await captured(page, 1);
  const saved = [first, (await copies(page)).at(-1)!];
  await page.waitForFunction(async () => (await (await fetch('/api/bootstrap')).json()).run?.shots?.length === 2);
  await page.reload();
  await ready(page);
  assert.match(await page.locator('#shot-number').textContent() ?? '', /03/);
  assert.equal(await controls(page, 'Unmute audio').getAttribute('aria-pressed'), 'true');
  assert.equal(await photo(page, '#mini-slots canvas:nth-child(1)'), saved[0]);
  assert.equal(await photo(page, '#mini-slots canvas:nth-child(2)'), saved[1]);
  await startAfterRestore();
  await controls(page, 'Switch to 2× telephoto zoom').tap();
  await frame(page).and(page.locator('[data-zoom=true]')).waitFor();
  await mobile.setOffline(true);
  await captured(page, 2);
  const third = (await copies(page)).at(-1)!;
  assert.ok(third && new Set([...saved, third]).size === 3);
  await controls(page, /See contact sheet/).tap();
  await page.getByRole('heading', { name: 'Contact sheet' }).waitFor();
  await page.waitForFunction(() => document.querySelector('#save-state')!.textContent?.includes('stored'));
  await mobile.setOffline(false);
  await controls(page, /Publish Scoop to Comments/).waitFor();
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('#publish')!.disabled);
  assert.equal(await page.locator('#grade').textContent(), 'S');
  const result = Number(await page.locator('#result-score').textContent());
  assert.ok(result >= 255, 'Scored ' + result);
  await controls(page, 'Select exposure 2').tap();
  await controls(page, 'Select exposure 1').tap();
  for (const [i, expected] of [...saved, third].entries()) {
    assert.equal(await photo(page, '#frames button:nth-child(' + (i + 1) + ') canvas'), expected);
  }
  await layout(page, '.result-nav');
  await page.screenshot({ path: evidence + '/flash-contact-sheet.png', animations: 'disabled' });
  await page.setViewportSize({ width: 390, height: 844 });
  await layout(page, '.result-nav');
  await page.screenshot({ path: evidence + '/flash-contact-390.png', animations: 'disabled' });
  await controls(page, /Compare your photo/).tap();
  assert.equal(await photo(page, '#dialog-body canvas'), saved[0]);
  await controls(page, 'See the editor’s frame').tap();
  await page.getByText(/Editor’s frame at/).waitFor();
  await controls(page, 'See your frame').tap();
  assert.equal(await photo(page, '#dialog-body canvas'), saved[0]);
  await controls(page, 'Back to contact sheet').tap();
  await controls(page, /Publish Scoop to Comments/).tap();
  await controls(page, 'Close dialog').tap();
  assert.equal((await localCall(page, '/__test/community')).comments.length, 0);
  await controls(page, /Publish Scoop to Comments/).focus();
  await page.keyboard.press('Enter');
  await page.getByLabel('Choose your headline').selectOption({ index: 1 });
  await controls(page, 'Post my scoop').focus();
  await page.screenshot({ path: evidence + '/flash-headline.png', animations: 'disabled' });
  await controls(page, 'Post my scoop').tap();
  await controls(page, /Open published scoop/).waitFor();
  await controls(page, 'Browse today’s scoops').waitFor();
  await controls(page, 'Browse today’s scoops').tap();
  await page.getByRole('heading', { name: new RegExp(`Edition ${plan.number} scoops`) }).waitFor();
  await page.getByText(/LocalPilot/).first().waitFor();
  const commentHref = await page.locator('#dialog-body a.text-button').first().getAttribute('href');
  assert.match(commentHref ?? '', /\/local\/comments\/t1_flash/);
  await controls(page, 'Close dialog').tap();
  const snapshot = await localCall(page, '/__test/community');
  assert.equal(snapshot.comments.length, 1);
  assert.match(snapshot.comments[0].body, /Shot 1 · \*\*\d+\/100\*\* · 1× Wide · \d+\.\ds +\n>!Something Borrowed, Bouquet Included/);
  await controls(page, /Open published scoop/).tap();
  await controls(page, 'Close dialog').tap();
  await controls(page, 'Join').tap();
  await controls(page, 'Close dialog').tap();
  assert.equal((await localCall(page, '/__test/community')).members.length, 0);
  await controls(page, 'Join').tap();
  await controls(page, 'Confirm Join').tap();
  await controls(page, 'Joined').waitFor();
  assert.equal((await localCall(page, '/__test/community')).members.length, 1);

  const archiveCount = (await localCall(page, '/api/bootstrap') as Bootstrap).archive.length;
  assert.equal(archiveCount, 5);
  await controls(page, 'Standings').tap();
  await page.getByText(/LocalPilot/).waitFor();
  await controls(page, 'Close dialog').tap();
  for (let i = 0; i < archiveCount; i++) {
    await controls(page, /Archive/).tap();
    await page.getByRole('button', { name: /^Play / }).nth(i).tap();
    await ready(page);
    await start(page);
    // Firing 3 burst snaps completes an unranked archive roll quickly!
    for (const left of ['2 FRAMES', '1 FRAME']) {
      await controls(page, 'Take photo').tap();
      await page.getByText(left).waitFor();
      const cooledAt = await visibleClock(page) + 14;
      await page.waitForFunction((t) => Number(document.querySelector<HTMLElement>('.camera')!.dataset.tick) >= t, cooledAt);
    }
    await controls(page, 'Take photo').tap();
    await print(page);
  }
  const recorded = (await localCall(page, '/api/bootstrap') as Bootstrap).run;
  assert.ok(recorded?.share && recorded.result?.score === result);

  const landscape = await mobile.newPage();
  await landscape.setViewportSize({ width: 667, height: 375 });
  watch(landscape);
  await landscape.goto(endpoint + '/game.html?as=LocalPilot');
  await controls(landscape, 'Practice').waitFor();
  await layout(landscape, '.result-nav');
  await controls(landscape, 'Practice').tap();
  await ready(landscape);
  await layout(landscape, '.film-strip');
  await landscape.screenshot({ path: evidence + '/flash-landscape.png', animations: 'disabled' });
  await landscape.clock.pauseAt(await landscape.evaluate(() => Date.now() + 2_000));
  await start(landscape);
  await landscape.keyboard.down('ArrowLeft');
  await landscape.clock.runFor(450);
  await landscape.keyboard.up('ArrowLeft');
  await landscape.clock.runFor(2_200);
  assert.ok(await landscape.locator('#cue').isHidden());
  await landscape.clock.runFor(1_000);
  assert.equal(await landscape.locator('#cue').textContent(), '→');
  await landscape.clock.runFor(10_000);
  await print(landscape);
  assert.match(await landscape.locator('#print-caption').textContent() ?? '', /expired/);
  await landscape.clock.resume();
  await landscape.close();

  const desktop = await browser.newPage({ viewport: { width: 920, height: 680 } });
  watch(desktop);
  await desktop.goto(endpoint + '/game.html?as=SecondReporter');
  await ready(desktop);
  await layout(desktop, '.film-strip');
  await desktop.screenshot({ path: evidence + '/flash-desktop.png', animations: 'disabled' });
  const next = await localCall(desktop, '/api/start', {}) as Run;
  const shots = plan.shots.map((assignment, i) => i === 0
    ? { tick: assignment.duration, commands: [], timeout: true }
    : reference(assignment));
  await localCall(desktop, '/api/checkpoint', { ...next, shots });
  const reply = await localCall(desktop, '/api/publish', { day: demoDay, shot: 2 });
  const published = await localCall(desktop, '/__test/community') as { comments: { id: string; body: string }[] };
  assert.match(published.comments.find((comment) => comment.id === reply.id)?.body ?? '', /Shot 3 · \*\*\d+\/100\*\* · 2× Telephoto/);
  await localCall(page, '/__test/comments', { id: recorded.share.id, score: 8 });
  await localCall(desktop, '/__test/comments', { id: reply.id, score: 6 });
  await localCall(desktop, '/__test/clock', { date: dayAt(1, demoDay) + 'T00:30:00Z' });
  await localCall(desktop, '/internal/close-edition', {});
  await desktop.goto(endpoint + '/preview.html');
  await desktop.getByText(/TOP SCOOP · u\/LocalPilot/).waitFor();
  await desktop.locator('#read-winner').waitFor();
  assert.match(await desktop.locator('#read-winner').getAttribute('href') ?? '', /\/local\/comments\/t1_flash/);
  assert.equal(await photo(desktop, '#teaser canvas'), first);
  await desktop.screenshot({ path: evidence + '/flash-winning-preview.png', animations: 'disabled' });
  await desktop.getByText(/Something Borrowed, Bouquet Included/).waitFor();
  await controls(desktop, /Open viewfinder/).click();
  await ready(desktop);
  await controls(desktop, /Archive/).click();
  await controls(desktop, 'Read yesterday’s front page').click();
  await desktop.getByRole('heading', { name: 'Something Borrowed, Bouquet Included' }).waitFor();
  await desktop.locator('#dialog-body canvas').waitFor();
  assert.equal(await photo(desktop, '#dialog-body canvas'), first);
  await desktop.goto(endpoint + '/preview.html');
  const final = await localCall(desktop, '/__test/community');
  assert.deepEqual(final.flair, ['LocalPilot']);

  // Verify two days sharing the same hub thread filter "Browse today's scoops" strictly by current edition day
  const day2 = dayAt(1, demoDay);
  await desktop.goto(endpoint + '/game.html?as=DayTwoScooper');
  await ready(desktop);
  const d2Plan = edition(day2);
  const d2Roll = await localCall(desktop, '/api/start', {}) as Run;
  await localCall(desktop, '/api/checkpoint', { ...d2Roll, shots: d2Plan.shots.map((a) => reference(a)) });
  await localCall(desktop, '/api/publish', { day: day2, shot: 0 });
  await desktop.reload();
  await controls(desktop, 'Browse today’s scoops').waitFor();
  await controls(desktop, 'Browse today’s scoops').click();
  await desktop.getByRole('heading', { name: new RegExp(`Edition ${d2Plan.number} scoops`) }).waitFor();
  await desktop.getByText(/u\/DayTwoScooper/).waitFor();
  assert.equal(await desktop.getByText(/u\/LocalPilot/).count(), 0);
  const d2Href = await desktop.locator('#dialog-body a.text-button').first().getAttribute('href');
  assert.match(d2Href ?? '', /\/local\/comments\/t1_flash/);
  await controls(desktop, 'Close dialog').click();
  await controls(desktop, 'Stage a Scoop').click();
  await page.getByText(/Pick a venue/i).count().catch(() => 0);
  await desktop.getByRole('button', { name: 'Publish Challenge Post' }).click();
  const stagedHref = await desktop.locator('#dialog-body a.text-button').first().getAttribute('href');
  assert.match(stagedHref ?? '', /\/preview\.html\?post=t3_scoop/);
  await desktop.goto(endpoint + stagedHref!);
  await desktop.getByText(/CUSTOM SCOOP · u\/DayTwoScooper/).waitFor();
  await controls(desktop, /Open viewfinder/).click();
  await ready(desktop);
  assert.match(await desktop.locator('#shot-number').textContent() ?? '', /01 \/ 01/);
  await desktop.goto(endpoint + '/preview.html');

  await localCall(desktop, '/__test/comments', { id: recorded.share.id, excluded: true });
  await localCall(desktop, '/internal/eligibility', {});
  await desktop.reload();
  await desktop.getByText(/TOP SCOOP · u\/SecondReporter/).waitFor();
  assert.notEqual(await photo(desktop, '#teaser canvas'), first);

  const levels = await mobile.newPage();
  watch(levels);
  await levels.setViewportSize({ width: 320, height: 667 });
  await levels.clock.install();
  await levels.goto(endpoint + '/game.html?as=LevelTester');
  await ready(levels);
  await layout(levels, '.mast');
  for (const [index, level] of bonusLevels.entries()) {
    await controls(levels, 'Levels').tap();
    await controls(levels, `${index + 1}. ${level.title}`).tap();
    await ready(levels);
    assert.equal(await levels.locator('#ready-title').textContent(), level.title);
    assert.match(await levels.locator('#shot-number').textContent() ?? '', /01 \/ 01/);
  }
  await controls(levels, 'Levels').tap();
  await controls(levels, '1. The Bouquet Relay').tap();
  await ready(levels);
  await levels.clock.pauseAt(await levels.evaluate(() => Date.now() + 2_000));
  await controls(levels, 'Start level').tap();
  await levels.clock.runFor(12_000);
  await print(levels);
  await controls(levels, 'See contact sheet →').tap();
  await controls(levels, 'Retry level').waitFor();
  assert.equal(await levels.locator('#result-max').textContent(), '/100');
  assert.ok(await levels.locator('#publish').isHidden());
  assert.equal((await localCall(levels, '/api/bootstrap?as=LevelTester') as Bootstrap).run, undefined);
  await controls(levels, 'Next level').tap();
  await ready(levels);
  assert.equal(await levels.locator('#ready-title').textContent(), 'Cake in the Crowd');
  await levels.clock.resume();
  await levels.close();

  assert.deepEqual(errors, []);
  console.log('Local Chromium · edition ' + plan.number + ' · ' + demoDay + ' UTC · official score ' + result + '/300 (S)');
  console.log('Passed feed expansion, 2D touch, 3-frame burst and best-frame selection, silent lock, pause, 2x zoom + flash, 2-photo restore, offline retry, 5 archives, practice timeout, layout, publishing, Join and second-player winner/moderation/flair.');

  async function startAfterRestore() {
    await controls(page, 'Open shutter').tap();
    await page.locator('.camera[data-stage=active]').waitFor();
  }
} finally {
  await browser?.close();
  server.kill();
}
