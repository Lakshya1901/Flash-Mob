import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
const [baselinePath, currentPath = 'flash-mob'] = process.argv.slice(2);
if (!baselinePath) throw new Error('Usage: node scripts/compare-camera.mjs <baseline flash-mob directory> [current flash-mob directory]');
const current = resolve(currentPath);
const original = resolve(baselinePath);
const require = createRequire(current + '/package.json');
const { chromium } = require('playwright-core');
const { build } = require('esbuild');
const server = spawn(process.execPath, ['--import', 'tsx', 'scripts/local.ts', '0', '2026-11-25'], {
  cwd: current, stdio: ['ignore', 'pipe', 'inherit'],
});
const [line] = await once(server.stdout, 'data');
const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  for (const [path, root] of [['old', original], ['new', current]]) {
    const { outputFiles: [bundle] } = await build({ stdin: { contents:
      "export * from './src/shared/roll.ts'; export * from './src/client/scene.ts';", resolveDir: root }, bundle: true, write: false, format: 'esm' });
    await page.route(url + '/' + path + '.mjs', route => route.fulfill({ contentType: 'application/javascript', body: bundle.text }));
  }
  await page.goto(url + '/preview.html');
  const result = await page.evaluate(async () => {
    const [a, b] = await Promise.all([import('/old.mjs'), import('/new.mjs')]);
    const same = (x, y) => { if (JSON.stringify(x) !== JSON.stringify(y)) throw Error('Different replay output'); };
    let ticks = 0, images = 0, samples = [];
    const twists = new Set();
    for (let day = 0; day < 5; day++) {
      const deck = b.edition(b.dayAt(day, b.demoDay));
      const [oldArt, art] = await Promise.all([a.loadArt(deck), b.loadArt(deck, [0, 1, 2])]);
      for (const [index, shot] of deck.shots.entries()) {
        twists.add(shot.twist);
        const commands = [
          [0, 'pan', shot.center], [0, 'flip', Number(shot.reverse)], [0, 'flash', 1],
          [shot.windows[0][0] + 12, 'flash', 0], [shot.windows[1][0] - 20, 'pan', shot.center + 50],
        ];
        const advance = b.createCamera(shot);
        for (let tick = 0; tick <= shot.duration; tick++) {
          const trace = { tick, commands };
          same(a.replay(shot, trace), advance(tick, commands));
          ticks++;
        }
        for (const trace of [
          b.reference(shot), b.reference(shot, 1), { tick: shot.duration, commands, timeout: true },
        ]) {
          same(a.evaluate(shot, trace), b.evaluate(shot, trace));
          same(a.reprint(deck, index, trace, oldArt).toDataURL(), b.reprint(deck, index, trace, art).toDataURL());
          images++;
        }
        samples.push({ deck, shot, commands, oldArt, art });
      }
    }
    const span = (api, current) => {
      const canvas = document.createElement('canvas');
      canvas.width = 720;
      canvas.height = 570;
      let simulation = 0, drawing = 0;
      for (const { deck, shot, commands, oldArt, art } of samples) {
        const advance = current && api.createCamera(shot);
        for (let tick = 0; tick <= shot.duration; tick += 6) {
          const start = performance.now();
          const frame = current ? advance(tick, commands) : api.replay(shot, { tick, commands });
          const paintStart = performance.now();
          api.paint(canvas, current ? art : oldArt, deck, shot, frame, current);
          simulation += paintStart - start;
          drawing += performance.now() - paintStart;
        }
      }
      return { simulation, drawing };
    };
    return { ticks, images, twists: [...twists], before: span(a, false), after: span(b, true) };
  });
  assert.equal(result.twists.length, 5);
  console.log(JSON.stringify(result, null, 2));
} finally { await browser.close(); server.kill(); }
