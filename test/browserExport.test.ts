import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { TabCapture } from '../src/extension/tabCapture.ts';
import type { BrowserAction } from '../src/shared/browser.ts';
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

test('silent tab recording survives start request completion, restarts, exports privately, and stops on detach', async t => {
  const directory = await isolatedTemp(t);
  // A generated, solid navy 16 × 12 lossy WebP, including its RIFF wrapper.
  const frame = { data: 'UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoQAAwAAkA8JaACdAFAAAD++ajv/z0z/7l/+tvYzGE0kdgA' };
  const tab = new TabCapture();
  const controller = new AbortController();
  let now = 0;
  const clock = globalThis.performance;
  const targets: number[] = [];
  t.mock.timers.enable({ apis: ['setTimeout'] });
  Object.assign(globalThis, {
    self: globalThis,
    performance: { now: () => now },
    chrome: {
      tabs: { get: async () => ({ url: 'https://example.test/' }) },
      debugger: {
        sendCommand: async ({ tabId }: { tabId: number }, method: string) => {
          assert.equal(method, 'Page.captureScreenshot');
          targets.push(tabId);
          return frame;
        },
      },
    },
  });
  t.after(() => {
    tab.detach(19);
    globalThis.performance = clock;
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'self');
  });
  const run = (action: BrowserAction, signal = new AbortController().signal) =>
    tab.run(19, { action }, signal, async (method, options) => {
      assert.equal(method, 'Page.captureScreenshot');
      assert.deepEqual(options, { format: 'webp', quality: 65, captureBeyondViewport: false });
      return frame;
    });
  const advance = async (ms: number) => {
    now += ms;
    t.mock.timers.tick(ms);
    await nextTurn();
  };
  await run('recordStart', controller.signal);
  controller.abort();
  await advance(250);
  assert.deepEqual(targets, [19]);
  assert.deepEqual(JSON.parse(await run('recording')), { recording: true, frames: 2, bytes: 80, durationMs: 250 });
  await assert.rejects(run('recordStart'), /recordRestart/);
  await run('recordRestart');
  assert.equal(JSON.parse(await run('recording')).frames, 1);
  await advance(250);
  const content = text(await run('recordStop'));
  assert.match(content.text, /^arkride-export:webm:/);
  const [result] = await browserResult('recordStop', [content], new AbortController().signal);
  assert.ok(result?.type === 'text');
  assert.equal(dirname(dirname(result.text)), directory);
  assert.equal(basename(result.text), 'recording.webm');
  const bytes = await readFile(result.text);
  assert.equal(bytes.readUInt32BE(), 0x1a45dfa3);
  assert.ok(bytes.includes('V_VP8'));
  const vp8 = Buffer.from(frame.data, 'base64').subarray(20);
  const last = bytes.lastIndexOf(vp8);
  assert.ok(bytes.indexOf(vp8) >= 0 && bytes.indexOf(vp8) < last);
  assert.equal(tab.recordingActive, false);
  await assert.rejects(run('recordStop'), /Start a recording/);
  await run('recordStart');
  await advance(60_000);
  assert.equal(tab.recordingActive, false);
  assert.match(JSON.parse(await run('recording')).reason, /limit/);
  await run('recordRestart');
  tab.detach(19);
  await advance(500);
  assert.deepEqual(targets, [19, 19]);
  assert.equal(JSON.parse(await run('recording')).frames, 0);
  bytes[last + 3] = 0; // Corrupt the last VP8 keyframe without changing the EBML header.
  await assert.rejects(browserResult('recordStop', [text(`arkride-export:webm:${bytes.toString('base64')}`)], new AbortController().signal), /Invalid browser WebM/);
  assert.equal((await readdir(directory)).length, 1);
});

test('cancelling while the export directory is being created removes it', async t => {
  const directory = await isolatedTemp(t);
  const controller = new AbortController();
  const saving = browserResult('harStop', [reply('har', '{}')], controller.signal);
  controller.abort();
  await assert.rejects(saving, { name: 'AbortError' });
  assert.deepEqual(await readdir(directory), []);
});
