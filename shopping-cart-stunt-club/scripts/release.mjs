import { spawnSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const output = resolve(process.argv[2] ?? 'cart-stunt-club-devvit.zip');
const staged = await mkdtemp(join(tmpdir(), 'cart-release-'));
const root = join(staged, 'shopping-cart-stunt-club');
try {
  await mkdir(root);
  await mkdir(dirname(output), { recursive: true });
  for (const filename of ['README.md', 'devvit.json', 'package.json', 'package-lock.json',
    'vite.config.ts', 'tsconfig.json', 'tsconfig.client.json', '.gitignore']) {
    await copyFile(filename, join(root, filename));
  }
  for (const directory of ['src', 'dist', 'scripts', 'test']) {
    await cp(directory, join(root, directory), { recursive: true, filter: (name) => !name.endsWith('.map') });
  }
  const zip = join(staged, 'shopping-cart-stunt-club.zip');
  const result = spawnSync('zip', ['-q', '-r', zip, 'shopping-cart-stunt-club'], { cwd: staged, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('zip exited ' + result.status);
  await copyFile(zip, output);
  console.log(output);
} finally {
  await rm(staged, { recursive: true, force: true });
}
