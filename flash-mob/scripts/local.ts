import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { demoDay } from '../src/shared/roll.ts';
import type { Viewer } from '../src/server/daily.ts';
import { routes } from '../src/server/routes.ts';
import { MemoryStore } from '../src/server/store.ts';
import { LocalReddit } from './local-reddit.ts';

const args = process.argv.slice(2);
const port = Number(args[0] ?? 3000);
const day = args[1] ?? demoDay;
if (!Number.isInteger(port) || port < 0 || port > 65535 || !/^\d{4}-\d{2}-\d{2}$/.test(day)) {
  throw new Error('Usage: npm run preview -- [port] [UTC day in YYYY-MM-DD]');
}
let now = new Date(day + 'T20:00:00Z');
if (Number.isNaN(now.getTime())) throw new Error('Invalid UTC day.');
const clock = () => now;
const context = new AsyncLocalStorage<Viewer>();
const reddit = new LocalReddit(clock);
const runtime = routes({ viewer: () => context.getStore()!, clock, store: new MemoryStore(), reddit });
const app = new Hono();
app.use('*', async (c, next) => {
  const query = c.req.query('as');
  const saved = c.req.header('cookie')?.match(/(?:^|;\s*)flash_player=(\w{1,30})(?:;|$)/)?.[1];
  const name = query && /^\w{1,30}$/.test(query) ? query : saved ?? 'LocalPilot';
  const postId = c.req.query('post');
  const postRecord = postId ? reddit.posts.get(postId) : undefined;
  if (postId && !postRecord) return c.text('Custom scoop not found', 404);
  if (query === name) c.header('Set-Cookie', 'flash_player=' + name + '; Path=/; SameSite=Lax; HttpOnly');
  return context.run({
    id: name === 'Guest' ? '' : 't2_' + name.toLowerCase(),
    username: name,
    subreddit: 'FlashClub',
    ...(postRecord && { postId: postRecord.id, post: postRecord.spec, author: postRecord.author }),
  }, next);
});
app.route('/', runtime);
if (process.env.FLASH_TEST_CONTROLS === '1') {
  app.post('/__test/clock', async (c) => {
    const { date } = await c.req.json<{ date: string }>();
    const instant = new Date(date);
    if (Number.isNaN(instant.getTime())) return c.text('Invalid date', 400);
    now = instant;
    return c.json({ date });
  });
  app.post('/__test/comments', async (c) => {
    const { id, score, excluded } = await c.req.json<{ id: string; score?: number; excluded?: boolean }>();
    const record = reddit.comments.get(id);
    if (!record) return c.text('Unknown local comment', 404);
    if (typeof score === 'number') record.score = score;
    if (typeof excluded === 'boolean') record.excluded = excluded;
    return c.json(record);
  });
  app.get('/__test/community', (c) => c.json({ comments: [...reddit.comments.values()], members: [...reddit.members], flair: [...reddit.awarded] }));
}
app.get('/local/comments/:id', (c) => {
  const comment = reddit.comments.get(c.req.param('id'));
  if (!comment || comment.excluded) return c.text('Comment not found', 404);
  return c.html(`<!doctype html><html><body style="font-family:sans-serif;background:#f4ead2;padding:24px;max-width:640px;margin:auto"><h2>u/${comment.username} · ${comment.score} votes</h2><pre style="white-space:pre-wrap">${comment.body}</pre><p><a href="/local/thread">Browse all scoops</a></p></body></html>`);
});
app.get('/local/thread', (c) => {
  const list = [...reddit.comments.values()].filter((x) => !x.excluded);
  const items = list.map((x) => `<li style="margin:12px 0"><strong>u/${x.username}</strong> (${x.score} votes) · <a href="${x.url}">Read scoop</a><pre style="white-space:pre-wrap">${x.body}</pre></li>`).join('');
  return c.html(`<!doctype html><html><body style="font-family:sans-serif;background:#f4ead2;padding:24px;max-width:680px;margin:auto"><h1>Today’s Filed Scoops (${list.length})</h1><ul>${items || '<li>No scoops filed yet.</li>'}</ul></body></html>`);
});
const fileTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const clientDir = resolve('dist/client');
await readFile(resolve(clientDir, 'preview.html')).catch(() => { throw new Error('Build the app first with npm run build.'); });
app.get('/favicon.ico', (c) => c.body(null, 204));
app.get('*', async (c) => {
  const path = c.req.path === '/' ? '/preview.html' : c.req.path;
  const file = resolve(clientDir, '.' + path);
  const type = fileTypes[extname(file)];
  if (!type || !file.startsWith(clientDir + '/')) return c.text('Not found', 404);
  try {
    c.header('Content-Type', type);
    if (type.startsWith('image/') || type.startsWith('font/')) c.header('Cache-Control', 'public, max-age=3600');
    return c.body(await readFile(file));
  } catch {
    return c.text('Not found', 404);
  }
});
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info) => {
  console.log('Flash Mob local playtest: http://127.0.0.1:' + info.port + '/preview.html');
});
