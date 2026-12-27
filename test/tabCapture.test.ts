import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BrowserAction } from '../src/shared/browser.ts';
import { jsonExport } from '../src/extension/browserExports.ts';
import { pageProfile } from '../src/extension/pageProfile.ts';
import { pageTrace } from '../src/extension/pageTrace.ts';
import { TabCapture } from '../src/extension/tabCapture.ts';

const signal = new AbortController().signal;
const unexpected = async (method: string) => assert.fail(`Unexpected command ${method}`);

function decode(result: string, kind: string) {
  const prefix = `arkride-export:${kind}:`;
  assert.ok(result.startsWith(prefix));
  const json = Buffer.from(result.slice(prefix.length), 'base64').toString('utf8');
  assert.doesNotMatch(json, /private/);
  return JSON.parse(json);
}

test('PDF and multi-chunk UTF-8 JSON exports preserve the payload', async () => {
  const tab = new TabCapture();
  const pdf = await tab.run(1, { action: 'pdf' }, signal, async method => {
    assert.equal(method, 'Page.printToPDF');
    return { data: 'JVBERi0=' };
  });
  assert.equal(pdf, 'arkride-export:pdf:JVBERi0=');
  const value = { text: '編集'.repeat(5000) };
  assert.deepEqual(decode(jsonExport('trace', value), 'trace'), value);
});

test('CPU profiles keep sample locations and timing, not script URLs or dynamic page names', async () => {
  const commands: string[] = [];
  const tab = new TabCapture();
  const callFrame = { functionName: 'private', url: 'https://example.test/private', scriptId: '3', lineNumber: 2, columnNumber: 4 };
  const profile = { nodes: [{ id: 1, callFrame, deoptReason: 'private' }], samples: [1], timeDeltas: [30], startTime: 0, endTime: 30 };
  const run = (action: BrowserAction) =>
    tab.run(1, { action }, signal, async method => {
      commands.push(method);
      if (method === 'Profiler.stop') return { profile };
    });
  await assert.rejects(run('profileStop'), /Start/);
  await run('profileStart');
  await assert.rejects(run('profileStart'), /already/);
  const result = decode(await run('profileStop'), 'cpuprofile');
  assert.deepEqual(result.samples, [1]);
  assert.equal(result.nodes[0].callFrame.lineNumber, 2);
  assert.deepEqual(commands, ['Profiler.enable', 'Profiler.start', 'Profiler.stop', 'Profiler.disable']);
});

test('missing CDP profiler uses only opted-in JS samples, preserves caller chains and stops on detach', async t => {
  const events = new EventTarget();
  let stopped = 0;
  const original = globalThis.performance;
  Object.assign(globalThis, {
    performance: { now: () => 1 },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    chrome: {
      scripting: {
        executeScript: async ({ func, args }: { func: typeof pageProfile; args: Parameters<typeof pageProfile> }) => [{ result: await func(...args) }],
      },
    },
  });
  t.after(() => {
    globalThis.performance = original;
    for (const key of ['Profiler', 'addEventListener', 'removeEventListener', 'arkrideProfile', 'chrome']) Reflect.deleteProperty(globalThis, key);
  });
  const tab = new TabCapture();
  const run = (action: BrowserAction) =>
    tab.run(1, { action }, signal, async method => {
      assert.equal(method, 'Profiler.enable');
      throw new Error(`{"code":-32601,"message":"'Profiler.enable' wasn't found"}`);
    });
  await assert.rejects(run('profileStart'), /Document-Policy: js-profiling/);
  class Profiler {
    constructor(options: object) {
      assert.deepEqual(options, { sampleInterval: 10, maxBufferSize: 10000 });
    }
    async stop() {
      stopped++;
      return {
        resources: ['https://example.test/private'],
        frames: [{ name: 'private', resourceId: 0, line: 3, column: 5 }],
        stacks: [{ frameId: 0 }, { frameId: 0, parentId: 0 }],
        samples: [{ timestamp: 2, stackId: 0 }, { timestamp: 12, stackId: 1 }, { timestamp: 22 }],
      };
    }
  }
  Object.assign(globalThis, { Profiler });
  await run('profileStart');
  const profile = decode(await run('profileStop'), 'cpuprofile');
  assert.deepEqual(profile.samples, [3, 4, 2]);
  assert.deepEqual(profile.timeDeltas, [1000, 10000, 10000]);
  assert.deepEqual(profile.nodes[0].children, [2, 3]);
  assert.deepEqual(profile.nodes[2].children, [4]);
  assert.equal(profile.nodes[3].hitCount, 1);
  assert.equal(profile.nodes[3].callFrame.lineNumber, 2);
  await run('profileStart');
  tab.detach(1);
  assert.equal(stopped, 2);
  events.dispatchEvent(new Event('pagehide'));
  assert.equal(stopped, 2);
});

test('HAR is opt-in and scoped to the attachment with no credentials, paths, headers or bodies', async () => {
  const tab = new TabCapture();
  const other = new TabCapture();
  const request = { method: 'POST', url: 'https://user:private@example.test/private?token=private', postData: 'private', headers: { Authorization: 'private' } };
  const start = { requestId: 'a', timestamp: 10, wallTime: 100, request };
  tab.event('Network.requestWillBeSent', start);
  await tab.run(1, { action: 'harStart' }, signal, async method => assert.equal(method, 'Network.enable'));
  other.event('Network.requestWillBeSent', start);
  tab.event('Network.requestWillBeSent', start);
  tab.event('Network.requestWillBeSent', { ...start, timestamp: 11, redirectResponse: { status: 302 } });
  tab.event('Network.responseReceived', { requestId: 'a', response: { status: 200, headers: { 'Set-Cookie': 'private' } } });
  tab.event('Network.loadingFinished', { requestId: 'a', timestamp: 11.5, encodedDataLength: 25 });
  const { log } = decode(await tab.run(1, { action: 'harStop' }, signal, unexpected), 'har');
  assert.equal(log.entries.length, 2);
  assert.equal(log.entries[0].response.status, 302);
  assert.equal(log.entries[1].request.url, 'https://example.test/');
  assert.equal(log.entries[1].response.status, 200);
  assert.equal(log.entries[1].time, 500);
  await assert.rejects(tab.run(1, { action: 'harStop' }, signal, unexpected), /Start/);
});

test('download waits consume only this tab’s observed completions, including ones before wait', async () => {
  const tab = new TabCapture();
  const other = new TabCapture();
  const start = { guid: 'private', suggestedFilename: 'private', url: 'https://example.test/private' };
  const done = { guid: 'private', state: 'completed', receivedBytes: 73, totalBytes: 73 };
  const wait = (current = signal) => tab.run(1, { action: 'waitForDownload' }, current, unexpected);
  other.event('Page.downloadWillBegin', start);
  tab.event('Page.downloadProgress', done);
  assert.match(await tab.run(1, { action: 'downloads' }, signal, unexpected), /No downloads/);
  tab.event('Page.downloadWillBegin', start);
  tab.event('Page.downloadProgress', done);
  assert.equal(await wait(), 'Download 1: completed, 73 of 73 bytes.');
  const pending = wait();
  other.event('Page.downloadProgress', done);
  tab.event('Page.downloadWillBegin', { guid: 'second' });
  tab.event('Page.downloadProgress', { ...done, guid: 'second', state: 'canceled' });
  assert.match(await pending, /Download 2: canceled/);
  const controller = new AbortController();
  const aborted = wait(controller.signal);
  controller.abort();
  await assert.rejects(aborted, { name: 'AbortError' });
  const detached = wait();
  tab.detach(1);
  await assert.rejects(detached, /detached/);
});

test('trace entries contain performance timing only and a replaced document cannot stop a newer trace', t => {
  const original = globalThis.PerformanceObserver;
  const clock = globalThis.performance;
  Object.assign(globalThis, {
    performance: {
      getEntriesByType: (type: string) => (type === 'navigation' ? [{ entryType: type, name: 'https://example.test/private', startTime: 0, duration: 32 }] : []),
    },
  });
  const events = new EventTarget();
  class Observer {
    static supportedEntryTypes = ['resource'];
    observe() {}
    takeRecords() {
      return [{ entryType: 'resource', name: 'https://example.test/private', startTime: 1.5, duration: 2 }];
    }
    disconnect() {}
  }
  Object.assign(globalThis, { PerformanceObserver: Observer, addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events) });
  t.after(() => {
    globalThis.PerformanceObserver = original;
    globalThis.performance = clock;
    for (const key of ['addEventListener', 'removeEventListener', 'arkrideTrace']) Reflect.deleteProperty(globalThis, key);
  });
  pageTrace('old', 'start');
  events.dispatchEvent(new Event('pagehide'));
  pageTrace('new', 'start');
  assert.deepEqual(pageTrace('old', 'stop'), { error: 'The traced document changed. Start another trace.' });
  const trace = decode(jsonExport('trace', pageTrace('new', 'stop')), 'trace');
  assert.equal(trace.traceEvents[0].name, 'navigation');
  assert.equal(trace.traceEvents[0].dur, 32000);
  assert.equal(trace.traceEvents[1].ts, 1500);
  assert.equal(trace.traceEvents[1].dur, 2000);
});
