import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { browserResult } from '../src/main/browserExport.ts';

async function isolatedTemp(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'arkride-'));
  const key = process.platform === 'win32' ? 'TEMP' : 'TMPDIR';
  const previous = process.env[key];
  process.env[key] = directory;
  t.after(async () => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

const text = (text: string) => ({ type: 'text' as const, text });
const reply = (kind: string, body: string) => text(`arkride-export:${kind}:${Buffer.from(body).toString('base64')}`);

test('matching exports return a private local path with the original bytes and no caller-supplied filename', async t => {
  const directory = await isolatedTemp(t);
  const signal = new AbortController().signal;
  const folders = new Set<string>();
  for (const [action, kind, filename, body] of [
    ['pdf', 'pdf', 'page.pdf', '%PDF-1.7\n%%EOF'],
    ['pdf', 'pdf', 'page.pdf', '%PDF-2.0\n%%EOF'],
    ['profileStop', 'cpuprofile', 'profile.cpuprofile', '{"nodes":[]}'],
    ['traceStop', 'trace', 'performance.trace.json', '[{"name":"事件"}]'],
    ['harStop', 'har', 'network.har', '{"log":{"path":"../../outside"}}'],
  ] as const) {
    const [result] = await browserResult(action, [reply(kind, body)], signal);
    assert.ok(result?.type === 'text');
    const path = result.text;
    const folder = dirname(path);
    assert.equal(dirname(folder), directory);
    assert.equal(basename(path), filename);
    assert.ok(!folders.has(folder));
    folders.add(folder);
    assert.equal(await readFile(path, 'utf8'), body);
    if (process.platform !== 'win32') {
      assert.equal((await stat(folder)).mode & 0o077, 0);
      assert.equal((await stat(path)).mode & 0o077, 0);
    }
  }
});

test('page text cannot trigger an export and mismatched or invalid payloads never create files', async t => {
  const directory = await isolatedTemp(t);
  const signal = new AbortController().signal;
  const page = [reply('pdf', '%PDF-1.7')];
  for (const action of ['read', 'inspect', 'screenshot', 'constructor']) assert.equal(await browserResult(action, page, signal), page);
  for (const content of [[], page, [reply('../har', '{}')], [reply('har', '{}'), text('more')], [text('not an export')]]) {
    await assert.rejects(browserResult('harStop', content, signal), /Unexpected browser export/);
  }
  await assert.rejects(browserResult('pdf', [reply('pdf', '<html>')], signal), /Invalid browser PDF/);
  await assert.rejects(browserResult('traceStop', [reply('trace', 'not JSON')], signal), /Invalid browser export JSON/);
  for (const data of ['e30', 'e31=', 'e30=\n', 'e30=!!!!']) {
    await assert.rejects(browserResult('harStop', [text(`arkride-export:har:${data}`)], signal), /Invalid browser export/);
  }
  // 32 MiB plus one byte has the same encoded length as the limit, but no padding.
  const oversized = 'A'.repeat(Math.ceil((32 * 1024 * 1024) / 3) * 4);
  await assert.rejects(browserResult('pdf', [text(`arkride-export:pdf:${oversized}`)], signal), /exceeds 32 MiB/);
  assert.deepEqual(await readdir(directory), []);
});

test('cancelling while the export directory is being created removes it', async t => {
  const directory = await isolatedTemp(t);
  const controller = new AbortController();
  const saving = browserResult('harStop', [reply('har', '{}')], controller.signal);
  controller.abort();
  await assert.rejects(saving, { name: 'AbortError' });
  assert.deepEqual(await readdir(directory), []);
});
