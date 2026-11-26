import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { demoDay } from '../src/shared/course.ts';
import type { Course } from '../src/shared/physics.ts';
import type { Trial } from '../src/shared/contracts.ts';
import type { Viewer } from '../src/server/daily.ts';
import { routes, type Actions } from '../src/server/routes.ts';
import { MemoryStore } from '../src/server/store.ts';

const port = Number(process.argv[2] ?? 3001);
const date = process.argv[3] ?? demoDay;
if (!Number.isInteger(port) || port < 0 || port > 65535 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  throw new Error('Usage: npm run preview -- [port] [UTC day in YYYY-MM-DD]');
}
let now = new Date(date + 'T20:00:00Z');
if (Number.isNaN(now.getTime())) throw new Error('Invalid UTC day.');
const actor = new AsyncLocalStorage<Viewer>();
const comments: { id: string; url: string; parent: string; username: string; text: string }[] = [];
const posts = new Map<string, { id: string; url: string; course: Course; author: string; trial?: Trial }>();
const joins = new Set<string>();
const userPost = (id: string) => '/preview.html?post=' + encodeURIComponent(id);
const actions: Actions = {
  share: async (text, viewer) => {
    const id = 't1_stunt' + (comments.length + 1);
    const row = { id, url: '/local/comments/' + id, parent: viewer.postId ?? 't3_stuntclub', username: viewer.username, text };
    comments.push(row);
    return row;
  },
  find: async (text, viewer) => comments.find((comment) => comment.text === text && comment.username === viewer.username && comment.parent === (viewer.postId ?? 't3_stuntclub')),
  publish: async (course, viewer, trial) => {
    const id = 't3_stunt' + (posts.size + 1);
    const row = { id, url: userPost(id), course, trial, author: viewer.username };
    posts.set(id, row);
    return row;
  },
  join: async (viewer) => { joins.add(viewer.id); },
};

const cart = routes({ store: new MemoryStore(), actions, viewer: () => actor.getStore()!, clock: () => now });
const app = new Hono();
app.use('*', async (c, next) => {
  const who = c.req.query('as');
  const saved = c.req.header('cookie')?.match(/(?:^|;\s*)cart_driver=(\w{1,30})(?:;|$)/)?.[1];
  const name = who && /^\w{1,30}$/.test(who) ? who : saved ?? 'LocalPilot';
  const postId = c.req.query('post');
  const stunt = postId ? posts.get(postId) : undefined;
  if (who === name) c.header('Set-Cookie', 'cart_driver=' + name + '; Path=/; SameSite=Lax; HttpOnly');
  if (postId && !stunt) return c.text('Stunt not found', 404);
  return actor.run({ id: name === 'Guest' ? '' : 't2_' + name.toLowerCase(),
    username: name, subreddit: 'StuntClub', postId: stunt?.id, post: stunt?.course, author: stunt?.author, trial: stunt?.trial }, next);
});
app.route('/', cart);

if (process.env.CART_TEST_CONTROLS === '1') {
  app.get('/__test/community', (c) => c.json({ comments, posts: [...posts.values()], members: [...joins] }));
  app.post('/__test/clock', async (c) => {
    const { date } = await c.req.json<{ date: string }>();
    const instant = new Date(date);
    if (Number.isNaN(instant.getTime())) return c.text('Invalid date', 400);
    now = instant;
    return c.json({ date });
  });
}
app.get('/local/comments/:id', (c) => {
  const comment = comments.find((entry) => entry.id === c.req.param('id'));
  return comment ? c.text(comment.text) : c.text('Comment not found', 404);
});

const fileTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
const client = resolve('dist/client');
await readFile(resolve(client, 'preview.html')).catch(() => { throw new Error('Build the app first with npm run build.'); });
app.get('/favicon.ico', (c) => c.body(null, 204));
app.get('*', async (c) => {
  const path = c.req.path === '/' ? '/preview.html' : c.req.path;
  const file = resolve(client, '.' + path);
  const type = fileTypes[extname(file)];
  if (!type || !file.startsWith(client + '/')) return c.text('Not found', 404);
  try {
    c.header('Content-Type', type);
    if (type.startsWith('image/') || type.startsWith('font/')) c.header('Cache-Control', 'public, max-age=3600');
    return c.body(await readFile(file));
  } catch { return c.text('Not found', 404); }
});
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, (info) => console.log('Cart local playtest: http://127.0.0.1:' + info.port + '/preview.html'));
