import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnostics, forgetDiagnostics, recordDiagnostic } from '../src/extension/browserDiagnostics.ts';
import { HeldInput } from '../src/extension/heldInput.ts';
import { pageMetrics, pageVitals, screenshotClip, webmcpList } from '../src/extension/pageMeasurements.ts';
import { run, setControl, stop } from '../src/extension/tools.ts';

test('diagnostics opt in by tab and category, discard replay and never expose payloads', async t => {
  t.after(() => forgetDiagnostics(1));
  const methods: string[] = [];
  const log = (id: number, type: string) => recordDiagnostic(id, 'Runtime.consoleAPICalled', { type, args: [{ value: 'private' }] });
  const enable = async (method: string) => {
    methods.push(method);
    if (method === 'Runtime.enable') log(1, 'warn');
  };
  const request = { url: 'https://user:private@example.test/private?token=private#private', method: 'GET', postData: 'private', headers: { Authorization: 'private' } };
  log(1, 'error');
  assert.match(await diagnostics(1, 'console', enable), /No matching/);
  log(2, 'warn');
  log(1, 'log');
  log(1, 'error');
  recordDiagnostic(1, 'Runtime.exceptionThrown', { exceptionDetails: { lineNumber: 5, columnNumber: 3, text: 'private' } });
  assert.equal(await diagnostics(1, 'errors', enable), 'error (1 argument)\nexception at 6:4');
  assert.equal(await diagnostics(1, 'console', enable), 'log (1 argument)\nerror (1 argument)\nexception at 6:4');
  recordDiagnostic(1, 'Network.requestWillBeSent', { request });
  assert.match(await diagnostics(1, 'requests', enable), /No matching/);
  recordDiagnostic(1, 'Network.requestWillBeSent', { request });
  recordDiagnostic(1, 'Network.responseReceived', { type: 'Fetch', response: { ...request, status: 401 } });
  assert.equal(await diagnostics(1, 'requests', enable), 'GET https://example.test\n401 Fetch https://example.test');
  for (let i = 0; i < 100; i++) log(1, 'info');
  assert.match(await diagnostics(1, 'errors', enable), /No matching/);
  await diagnostics(1, 'clearConsole', enable);
  assert.match(await diagnostics(1, 'console', enable), /No matching/);
  assert.match(await diagnostics(1, 'requests', enable), /401/);
  await diagnostics(1, 'clearRequests', enable);
  assert.match(await diagnostics(1, 'requests', enable), /No matching/);
  assert.deepEqual(methods, ['Runtime.enable', 'Network.enable']);
  log(1, 'error');
  forgetDiagnostics(1);
  assert.match(await diagnostics(1, 'errors', enable), /No matching/);
});

test('held modifiers follow real keyboard and pointer events and never release a user key', () => {
  const held = new HeldInput();
  assert.throws(() => held.key('Control', false), /not held/);
  assert.equal(held.key('Shift', true).modifiers, 8);
  assert.equal(held.key('a', true).key, 'A');
  assert.equal(held.key('a', false).modifiers, 8);
  const spot = { x: 12, y: 20, label: '' };
  assert.equal(held.mouse('mousePressed', spot, { button: 'right' }).buttons, 2);
  assert.equal(held.mouse('mouseMoved', spot, {}).modifiers, 8);
  assert.equal(held.mouse('mouseReleased', spot, { button: 'right' }).buttons, 0);
  assert.equal(held.key('Shift', false).modifiers, 0);
  held.release(() => assert.fail('no inputs remain held'));
});

test('screenshot clips use document CSS pixels and reject empty or oversized areas', t => {
  const rect = { left: 10.2, right: 52.7, top: 20.5, bottom: 35.8 };
  const root = { scrollWidth: 1600, scrollHeight: 2400 };
  const environment = {
    document: { documentElement: root, querySelector: (selector: string) => (selector === '#target' ? { getBoundingClientRect: () => rect } : null) },
    innerWidth: 800,
    innerHeight: 600,
    scrollX: 100,
    scrollY: 200,
    devicePixelRatio: 2,
  };
  Object.assign(globalThis, environment);
  t.after(() => {
    for (const key of Object.keys(environment)) Reflect.deleteProperty(globalThis, key);
  });
  assert.deepEqual(pageMetrics(), { width: 800, height: 600, scrollX: 100, scrollY: 200, pageWidth: 1600, pageHeight: 2400, devicePixelRatio: 2 });
  assert.deepEqual(screenshotClip(false, null).clip, { x: 100, y: 200, width: 800, height: 600, scale: 0.5 });
  assert.deepEqual(screenshotClip(true, null).clip, { x: 0, y: 0, width: 1600, height: 2400, scale: 0.5 });
  assert.deepEqual(screenshotClip(false, '#target').clip, { x: 110, y: 220, width: 43, height: 16, scale: 0.5 });
  assert.match(screenshotClip(false, '#missing').error!, /No element/);
  rect.right = rect.left;
  assert.match(screenshotClip(false, '#target').error!, /empty/);
  root.scrollHeight = 100000;
  assert.match(screenshotClip(true, null).error!, /too large/);
});

test('vitals report the worst shift window without recent user input', t => {
  const original = globalThis.PerformanceObserver;
  class Observer {
    static supportedEntryTypes = ['layout-shift'];
    observe() {}
    disconnect() {}
    takeRecords() {
      return [
        { startTime: 100, value: 0.1 },
        { startTime: 800, value: 0.4 },
        { startTime: 2300, value: 0.2 },
        { startTime: 2500, value: 0.8, hadRecentInput: true },
      ];
    }
  }
  Object.assign(globalThis, { PerformanceObserver: Observer });
  t.after(() => {
    globalThis.PerformanceObserver = original;
  });
  assert.equal(pageVitals().cls, 0.5);
});

test('WebMCP discovery lists only distinct tool names, including declarative forms', async t => {
  const modelContextTesting = { listTools: () => [{ name: 'lookup', description: 'private' }] };
  Object.assign(navigator, { modelContextTesting });
  Object.assign(globalThis, { document: { querySelectorAll: () => [{ getAttribute: () => 'lookup' }, { getAttribute: () => 'search' }] } });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'modelContextTesting');
    Reflect.deleteProperty(globalThis, 'document');
  });
  assert.deepEqual(await webmcpList(), { discovery: 'registered and declarative', tools: ['lookup', 'search'] });
  Reflect.deleteProperty(navigator, 'modelContextTesting');
  assert.deepEqual(await webmcpList(), { discovery: 'declarative forms only', tools: ['lookup', 'search'] });
});

test('stop releases keys and mouse buttons at the last position before detaching', async t => {
  const commands: [string, object][] = [];
  const tab = { id: 9, windowId: 1, url: 'https://example.test/' };
  Object.assign(globalThis, {
    self: globalThis,
    chrome: {
      storage: { local: { set: async () => {} } },
      tabs: { get: async () => tab, onRemoved: { addListener() {}, removeListener() {} } },
      debugger: {
        attach: async () => {
          throw new Error('Already attached');
        },
        sendCommand: async (_target: object, method: string, params: object) => {
          commands.push([method, params]);
          if (method === 'Page.captureScreenshot') return { data: 'encoded' };
        },
        detach: async () => commands.push(['detach', {}]),
      },
      scripting: {
        executeScript: async ({ func, args }: { func: unknown; args?: [string, unknown[]] }) => {
          if (func === screenshotClip) return [{ result: { clip: { x: 0, y: 0, width: 300, height: 200, scale: 1 } } }];
          return [{ result: { value: args?.[0] === 'viewport' ? { width: 800, height: 600 } : null } }];
        },
      },
    },
  });
  t.after(() => {
    setControl(false);
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'self');
  });
  setControl(true);
  const act = (args: object) => run(1, { tabId: 9, ...args });
  await act({ action: 'emulate', width: 390, height: 844 });
  await act({ action: 'emulate', reset: true });
  assert.deepEqual(commands.splice(0), [
    ['Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 0, mobile: false }],
    ['Emulation.clearDeviceMetricsOverride', {}],
  ]);
  assert.deepEqual(await act({ action: 'screenshot', format: 'jpeg', quality: 0 }), [{ type: 'image', data: 'encoded', mimeType: 'image/jpeg' }]);
  assert.deepEqual(commands.pop(), ['Page.captureScreenshot', { format: 'jpeg', quality: 0, clip: { x: 0, y: 0, width: 300, height: 200, scale: 1 }, captureBeyondViewport: true }]);
  await act({ action: 'keyDown', key: 'Control' });
  await act({ action: 'mouseDown', button: 'right', x: 45, y: 80 });
  stop();
  assert.deepEqual(commands.slice(-3), [
    ['Input.dispatchMouseEvent', { type: 'mouseReleased', x: 45, y: 80, button: 'right', buttons: 0, modifiers: 2, clickCount: 1 }],
    ['Input.dispatchKeyEvent', { type: 'keyUp', code: 'ControlLeft', key: 'Control', windowsVirtualKeyCode: 17, modifiers: 0 }],
    ['detach', {}],
  ]);
});
