import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StaticServers } from '../src/main/liveServe.ts';

/** Sends the path as written: no client normalization of `..`. */
function get(url: string, path: string, method = 'GET') {
  const { port } = new URL(url);
  const { promise, resolve, reject } = Promise.withResolvers<{ status: number; headers: IncomingHttpHeaders; body: string }>();
  const request = httpRequest({ host: '127.0.0.1', port, path, method, agent: false }, response => {
    let body = '';
    response.setEncoding('utf8');
    response.on('data', chunk => (body += chunk));
    response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body }));
  });
  request.on('error', reject);
  request.end();
  return promise;
}

test('serves the files of the root and nothing else', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'arkride-serve-'));
  const root = join(folder, 'site');
  mkdirSync(join(root, 'empty'), { recursive: true });
  mkdirSync(join(root, 'page'));
  mkdirSync(join(folder, 'private'));
  writeFileSync(join(root, 'index.html'), '<h1>home</h1>');
  writeFileSync(join(root, 'app.js'), 'console.log(1)');
  writeFileSync(join(root, 'page', 'index.html'), '<h1>page</h1>');
  writeFileSync(join(folder, 'secret.txt'), 'secret');
  writeFileSync(join(folder, 'private', 'secret.txt'), 'secret');
  const servers = new StaticServers();
  t.after(async () => {
    await servers.stop('a');
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });

  const { url, root: served } = await servers.start('a', root);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  assert.equal(served, root);
  assert.deepEqual(await servers.start('a', root), { url, root });
  assert.deepEqual(servers.status('a'), { url, root });

  const home = await get(url, '/');
  assert.equal(home.status, 200);
  assert.equal(home.body, '<h1>home</h1>');
  assert.match(home.headers['content-type']!, /^text\/html/);
  assert.equal(home.headers['cache-control'], 'no-store');
  assert.equal(home.headers['x-content-type-options'], 'nosniff');
  const script = await get(url, '/app.js?v=1');
  assert.equal(script.body, 'console.log(1)');
  assert.match(script.headers['content-type']!, /^text\/javascript/);
  assert.equal((await get(url, '/page/')).body, '<h1>page</h1>');
  assert.equal((await get(url, '/page')).headers.location, '/page/');
  const head = await get(url, '/app.js', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');

  assert.equal((await get(url, '/missing.js')).status, 404);
  assert.equal((await get(url, '/empty/')).status, 404, 'no listing of a folder without index.html');
  assert.equal((await get(url, '/../secret.txt')).status, 403);
  assert.equal((await get(url, '/%2e%2e%2fsecret.txt')).status, 403);
  assert.equal((await get(url, '/..%5csecret.txt')).status, process.platform === 'win32' ? 403 : 404);
  assert.equal((await get(url, '/index.html%00.js')).status, 400);
  assert.equal((await get(url, '/%E0%A4%A')).status, 400);
  const post = await get(url, '/', 'POST');
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, 'GET, HEAD');

  let linked = true;
  try {
    // A junction on Windows, which needs no privilege.
    symlinkSync(join(folder, 'private'), join(root, 'link'), 'junction');
  } catch {
    linked = false;
  }
  if (linked) assert.equal((await get(url, '/link/secret.txt')).status, 403);

  await servers.stop('a');
  assert.equal(servers.status('a'), null);
  await assert.rejects(get(url, '/'), { code: 'ECONNREFUSED' });
});

test('moves to a new root', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'arkride-serve-'));
  mkdirSync(join(folder, 'one'));
  mkdirSync(join(folder, 'two'));
  writeFileSync(join(folder, 'two', 'index.html'), 'two');
  const servers = new StaticServers();
  t.after(async () => {
    await servers.stop('a');
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  const first = await servers.start('a', join(folder, 'one'));
  const second = await servers.start('a', join(folder, 'two'));
  assert.equal((await get(second.url, '/')).body, 'two');
  if (first.url !== second.url) await assert.rejects(get(first.url, '/'), { code: 'ECONNREFUSED' });
});
