import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as tools from '../src/extension/tools.ts';

test('only the working tab’s top frame can open Arkride or stop page control', async () => {
  const event = { addListener() {}, removeListener() {} };
  const initialized = Promise.withResolvers<void>();
  const reading = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const fallback = Promise.withResolvers<void>();
  const opened: number[] = [];
  const stored: object[] = [];
  const tab = { id: 9, windowId: 1, active: true, url: 'https://example.com/' };
  const sender = { id: 'arkride', frameId: 0, tab };
  let receive!: (message: unknown, sender: chrome.runtime.MessageSender) => void;
  Object.assign(globalThis, {
    self: globalThis,
    chrome: {
      alarms: { create() {}, onAlarm: event },
      debugger: { onDetach: event, onEvent: event },
      windows: { onFocusChanged: event },
      tabs: { query: async () => [tab], get: async () => tab, onActivated: event, onCreated: event, onRemoved: event, onUpdated: event },
      storage: {
        onChanged: event,
        session: { get: async () => ({ tabOffset: 100 }) },
        local: { get: async () => ({ control: true, profileSecret: 'test' }), set: async (value: object) => stored.push(value) },
      },
      runtime: {
        id: sender.id,
        onMessage: { addListener: (listener: typeof receive) => (receive = listener) },
        onConnect: event,
        onStartup: event,
        onInstalled: event,
        openOptionsPage: fallback.resolve,
        sendNativeMessage() {
          initialized.resolve();
          return Promise.withResolvers().promise;
        },
      },
      sidePanel: {
        setPanelBehavior() {},
        async open({ tabId }: { tabId: number }) {
          opened.push(tabId);
          throw new Error('Panel unavailable');
        },
      },
      scripting: {
        async executeScript({ args }: { args?: unknown[] }) {
          if (args?.[0] === 'read') {
            reading.resolve();
            await finish.promise;
          }
          return [{ result: { value: 'Example' } }];
        },
      },
    },
  });
  // The worker registers its listeners at import time, after Chrome is available.
  await import('../src/extension/background.ts');
  await initialized.promise;
  const stop = { arkrideActivity: 'stop' };
  const open = { arkrideActivity: 'open' };
  receive(stop, sender);
  assert.equal(tools.controlOn(), true);
  const action = tools.run(1, { action: 'read', tabId: 109 });
  try {
    await Promise.race([reading.promise, action.then(() => assert.fail('Read finished before reaching the page'))]);
    for (const other of [
      { ...sender, frameId: 1 },
      { ...sender, id: 'other' },
      { ...sender, tab: { ...tab, id: 109 } },
      { id: sender.id, frameId: 0 },
    ]) {
      receive(open, other);
      receive(stop, other);
    }
    assert.equal(tools.controlOn(), true);
    receive(open, sender);
    assert.deepEqual(opened, [9]);
    await fallback.promise;
    receive(stop, sender);
    assert.equal(tools.controlOn(), false);
    assert.deepEqual(stored, [{ control: false }]);
    await assert.rejects(action, /Page control is off/);
  } finally {
    finish.resolve();
  }
});
