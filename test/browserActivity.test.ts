import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initTabIds, publicId } from '../src/extension/tabIds.ts';
import { cancel, currentActivity, isWorkingOn, run, setControl, stop, subscribeActivity } from '../src/extension/tools.ts';
import { BROWSER_ACTIONS } from '../src/shared/browser.ts';
import { browserActionLabel, type BrowserActivity } from '../src/shared/browserActivity.ts';

test('activity describes the action without copying arguments or exposing links', () => {
  for (const action of BROWSER_ACTIONS) {
    const args = { action, text: 'private', key: 'private', url: 'https://example.test/private', ref: 'private' };
    for (const done of [false, true]) {
      const label = browserActionLabel(args, `e2 link "Visit ${args.url}"`, done);
      assert.ok(label);
      assert.doesNotMatch(label, /private|example|e2|https/);
    }
  }
  assert.equal(browserActionLabel({ action: 'type', text: 'password' }, 'password'), 'Typing');
});

test('clicks and hovers show just a short, single-line accessible name', () => {
  const target = `e3 button ${JSON.stringify(' Save\n and \u202erestart ')}`;
  assert.equal(browserActionLabel({ action: 'click' }, target), 'Clicking “Save and restart”');
  assert.equal(browserActionLabel({ action: 'hover' }, target, true), 'Hovered over “Save and restart”');
  assert.equal(browserActionLabel({ action: 'click' }, 'e3 button ""'), 'Clicking');
  assert.equal(browserActionLabel({ action: 'click' }, 'x'.repeat(500)), `Clicking “${'x'.repeat(63)}…”`);
});

test('only the running job owns activity, including its grace period and late callbacks', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events: (BrowserActivity | null)[] = [];
  const unsubscribe = subscribeActivity(activity => events.push(activity));
  const removed = new Set<(id: number) => void>();
  const first = Promise.withResolvers<chrome.tabs.Tab>();
  const started = Promise.withResolvers<void>();
  const overlays: unknown[] = [];
  const tab = { id: 2, windowId: 1, active: true, url: 'https://example.test/' };
  Object.assign(globalThis, {
    self: globalThis,
    chrome: {
      storage: { local: { set: async () => {} }, session: { get: async () => ({ tabOffset: 1000 }) } },
      tabs: {
        onRemoved: { addListener: removed.add.bind(removed), removeListener: removed.delete.bind(removed) },
        get: async (id: number) => {
          if (id === 3) return { ...tab, id, url: 'chrome://settings/' };
          if (id !== 1) return tab;
          started.resolve();
          return first.promise;
        },
        update: async () => tab,
        query: async () => [tab],
      },
      windows: { update: async () => {} },
      scripting: {
        executeScript: async ({ args }: { args?: [string, unknown[]] }) => {
          if (args?.[0] === 'activity') overlays.push(args[1][0]);
          return [];
        },
      },
    },
  });
  t.after(() => {
    unsubscribe();
    setControl(false);
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'self');
  });
  await initTabIds();
  setControl(true);
  const pending = run(1, { action: 'read', tabId: publicId(1) });
  await started.promise;
  const show = { action: 'show', tabId: publicId(2) };
  const next = run(2, show);
  t.mock.timers.tick(5000);
  assert.deepEqual(events, [{ tabId: 1001, label: 'Reading the page' }]);
  cancel(1);
  assert.equal(currentActivity(), null);
  await assert.rejects(pending, /cancelled/);
  await next;
  first.resolve({ ...tab, id: 1 });
  await first.promise;
  assert.equal(isWorkingOn(2), true);
  assert.equal(isWorkingOn(1002), false);
  assert.deepEqual(currentActivity(), { tabId: 1002, label: 'Showing a tab' });
  assert.deepEqual(overlays, ['Showing a tab']);
  t.mock.timers.tick(1000);
  await run(3, { action: 'list' });
  assert.equal(isWorkingOn(2), false);
  assert.equal(overlays.at(-1), null);
  t.mock.timers.tick(1000);
  assert.equal(currentActivity()?.label, 'Listing tabs');
  t.mock.timers.tick(1000);
  assert.equal(currentActivity(), null);

  await run(4, show);
  for (const listener of removed) listener(2);
  assert.equal(currentActivity(), null);
  await run(5, show);
  stop();
  assert.equal(currentActivity(), null);
  const before = overlays.length;
  await run(7, { ...show, tabId: publicId(3) });
  assert.equal(isWorkingOn(3), true);
  cancel(7);
  assert.equal(currentActivity(), null);
  assert.equal(overlays.length, before);
  await run(6, show);
  setControl(false);
  assert.equal(currentActivity(), null);
  assert.equal(overlays.at(-1), null);
});
