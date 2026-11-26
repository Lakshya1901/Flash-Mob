import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { resolve } from 'node:path';

const [game, project = game, count = '5', flag] = process.argv.slice(2);
const coldOnly = flag === '--cold-only';
if (!['flash-mob', 'shopping-cart-stunt-club'].includes(game) || !Number.isInteger(Number(count)) || Number(count) < 1) {
  throw new Error('Usage: node scripts/measure-mobile.mjs <game> [project directory] [run count] [--cold-only]');
}
const cwd = resolve(project);
const flash = game === 'flash-mob';
const { chromium } = createRequire(resolve(cwd, 'package.json'))('playwright-core');
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/local.ts', '0', flash ? '2026-11-25' : '2026-11-26'],
  { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
const runs = [];
try {
  const [line] = await once(server.stdout, 'data');
  const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  for (let i = 0; i < Number(count); i++) {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.addInitScript(() => {
        const metrics = window.mobileMetrics = { callbacks: [], longTasks: 0, ready: 0 };
        new PerformanceObserver(list => { metrics.longTasks += list.getEntries().length; }).observe({ type: 'longtask' });
        const nativeFrame = window.requestAnimationFrame;
        window.requestAnimationFrame = (callback) => nativeFrame.call(window, time => {
          if (!document.querySelector('#camera, #stage')) return callback(time);
          const start = performance.now();
          const active = !!document.querySelector('[data-stage=active], [data-state=active]') && !document.querySelector('dialog[open]');
          callback(time);
          metrics.callbacks.push({ active, time, work: performance.now() - start });
        });
        const observer = new MutationObserver(() => {
          if (!document.querySelector('[data-stage=ready], [data-state=ready]')) return;
          metrics.ready = performance.now();
          observer.disconnect();
        });
        observer.observe(document, { subtree: true, attributes: true, attributeFilter: ['data-stage', 'data-state'] });
      });
      const transferred = () => page.evaluate(() => performance.getEntriesByType('navigation').concat(performance.getEntriesByType('resource'))
        .reduce((sum, entry) => sum + entry.transferSize, 0));
      await page.goto(url + '/preview.html?as=Bench' + i);
      await page.waitForLoadState('networkidle');
      const feedBytes = await transferred();
      const feedPaint = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
      await page.locator('#expand').click();
      await page.waitForFunction(() => window.mobileMetrics.ready > 0, undefined, { polling: 50 });
      const gameBytes = await transferred();
      const readyMs = await page.evaluate(() => window.mobileMetrics.ready);
      const load = { feedBytes, feedPaint, gameBytes, readyMs };
      if (coldOnly) {
        runs.push(load);
        continue;
      }
      const tick = flash ? '#camera' : '#stage';
      const reach = (t) => page.waitForFunction(([selector, at]) => +document.querySelector(selector).dataset.tick >= at,
        [tick, t], { polling: 12 });
      await page.locator(flash ? '#start' : '#left').click();
      await reach(20);
      await page.locator('#pause').click();
      const reader = () => page.evaluate(() => window.mobileMetrics.callbacks.length);
      const frozen = await reader();
      await page.waitForTimeout(10_000);
      const pausedCallbacks = await reader() - frozen;
      await page.getByRole('button', { name: flash ? 'Resume viewfinder' : 'Resume stunt' }).click();
      if (flash) {
        for (let shot = 0; shot < 3; shot++) {
          await reach(190);
          await page.locator('#shutter').click();
          await page.locator('#advance').click();
        }
        await page.locator('#practice').click();
      } else {
        await reach(96);
        await page.waitForSelector('#result');
        await page.locator('#retry').click();
      }
      await page.waitForSelector(flash ? '[data-stage=ready]' : '[data-state=ready]');
      const result = await page.evaluate(() => window.mobileMetrics);
      const active = result.callbacks.filter(frame => frame.active);
      const gaps = active.slice(1).map((frame, i) => frame.time - active[i].time).filter(gap => gap < 500);
      const p95 = (items) => items.sort((a, b) => a - b)[Math.floor(items.length * .95)];
      runs.push({ ...load, pausedCallbacks,
        frameP95: p95(gaps), callbackP95: p95(active.map(frame => frame.work)), longTasks: result.longTasks });
    } finally { await context.close(); }
  }
  const median = Object.fromEntries(Object.keys(runs[0]).map(key => [key, runs.map(row => row[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]]));
  console.log(JSON.stringify({ game, chromium: browser.version(), runs, median }, null, 2));
} finally {
  await browser.close();
  server.kill();
}
