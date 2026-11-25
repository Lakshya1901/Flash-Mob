import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import Ajv from 'ajv/dist/2020.js';

const readJSON = (path) => readFile(path, 'utf8').then(JSON.parse);
const manifest = await readJSON('devvit.json');
const schema = await readJSON('node_modules/@devvit/shared-types/schemas/config-file.v1.json');
const ajv = new Ajv({ strict: false });
ajv.addFormat('https-url', /^https:\/\//);
ajv.addSchema(await readJSON('node_modules/@devvit/shared-types/schemas/products.json'));
const validate = ajv.compile(schema);
assert.ok(validate(manifest), JSON.stringify(validate.errors));
for (const { entry } of Object.values(manifest.post.entrypoints)) {
  const html = await readFile(resolve(manifest.post.dir, entry), 'utf8');
  assert.match(html, /type="module"/);
  for (const [, reference] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (/^https?:/.test(reference)) continue;
    const file = reference.replace(/^\//, '');
    await readFile(resolve(manifest.post.dir, file));
  }
}
const server = await readFile(resolve(manifest.server.dir, manifest.server.entry), 'utf8');
assert.match(server, /require\(/);
assert.ok(!server.includes('local playtest:') && !server.includes('/__test/'));
console.log('Devvit schema, both client entry points and isolated CommonJS server bundle verified.');
