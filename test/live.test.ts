import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isLoopbackUrl, loopbackUrls } from '../src/shared/live.ts';

test('accepts only plain addresses on this computer', () => {
  for (const url of ['http://127.0.0.1:5173/', 'http://localhost:3000/x', 'http://[::1]:8080/', 'https://localhost/']) assert.equal(isLoopbackUrl(url), true, url);
  for (const url of ['https://example.com', 'file:///', 'http://user:pw@localhost/', 'http://127.0.0.1.evil.com/', 'javascript:alert(1)', 'ws://localhost:5173/', 'not a url']) {
    assert.equal(isLoopbackUrl(url), false, url);
  }
});

test('finds local addresses in output', () => {
  assert.deepEqual(loopbackUrls('  VITE v6\n\n  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.1.4:5173/\n'), ['http://localhost:5173/']);
  assert.deepEqual(loopbackUrls('Listening on http://127.0.0.1:3000. Open http://127.0.0.1:3000, (see http://localhost:8080/docs) or http://[::1]:4000'), [
    'http://127.0.0.1:3000',
    'http://localhost:8080/docs',
    'http://[::1]:4000',
  ]);
  assert.deepEqual(loopbackUrls('http://localhost/wiki/A_(b)'), ['http://localhost/wiki/A_(b)']);
  const many = Array.from({ length: 7 }, (_, index) => `http://localhost:${3000 + index}/`);
  assert.deepEqual(loopbackUrls(many.join(' ')), many.slice(0, 5));
});
