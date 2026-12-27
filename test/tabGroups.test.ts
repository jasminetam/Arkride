import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { openGroupedTab } from '../src/extension/tabGroups.ts';

function browser(t: TestContext) {
  const session: Record<string, unknown> = {};
  const groups = new Map([[1, { windowId: 1, title: 'Arkride', tabs: [99] }]]);
  const removed: number[] = [];
  const locks = new Map<string, Promise<unknown>>();
  let nextTab = 1;
  let nextGroup = 2;
  let windowId = 1;
  const tabs = {
    create: async ({ active }: { active: boolean }) => ({ id: nextTab++, windowId, active }),
    group: async (options: Parameters<typeof chrome.tabs.group>[0]) => {
      if ('groupId' in options) {
        const group = groups.get(options.groupId);
        if (!group) throw new Error('Group closed');
        group.tabs.push(options.tabIds);
        return options.groupId;
      }
      groups.set(nextGroup, { windowId: options.createProperties.windowId, title: '', tabs: [options.tabIds] });
      return nextGroup++;
    },
    remove: async (id: number) => removed.push(id),
  };
  const tabGroups = {
    query: async (options: { windowId: number }) => [...groups].filter(([, group]) => group.windowId === options.windowId).map(([id, group]) => ({ id, title: group.title })),
    update: async (id: number, options: { title: string }) => {
      groups.get(id)!.title = options.title;
    },
  };
  Object.assign(globalThis, {
    chrome: { tabs, tabGroups, storage: { session: { get: async () => session, set: async (values: object) => Object.assign(session, values) } } },
  });
  const previous = Object.getOwnPropertyDescriptor(navigator, 'locks');
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request(key: string, _options: unknown, run: () => Promise<void>) {
        const result = (locks.get(key) ?? Promise.resolve()).then(run, run);
        locks.set(key, result);
        return result;
      },
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'chrome');
    if (previous) Object.defineProperty(navigator, 'locks', previous);
    else Reflect.deleteProperty(navigator, 'locks');
  });
  const open = (window = 1) => {
    windowId = window;
    return openGroupedTab('https://example.test/', new AbortController().signal);
  };
  return { open, groups, tabs, tabGroups, removed };
}

test('concurrent opens share an Arkride group per window without adopting a matching user group', async t => {
  const { open, groups } = browser(t);
  const tabs = await Promise.all([open(), open(), open(2)]);
  assert.ok(tabs.every(tab => !tab.active));
  assert.deepEqual(
    [...groups.values()],
    [
      { windowId: 1, title: 'Arkride', tabs: [99] },
      { windowId: 1, title: 'Arkride', tabs: [1, 2] },
      { windowId: 2, title: 'Arkride', tabs: [3] },
    ],
  );
});

test('renamed and moved groups are left alone, and a group closed during join is replaced', async t => {
  const { open, groups, tabs } = browser(t);
  await open();
  groups.get(2)!.title = 'Personal';
  await open();
  groups.get(3)!.windowId = 2;
  await open();
  const join = tabs.group;
  tabs.group = options => {
    if ('groupId' in options) groups.delete(options.groupId);
    return join(options);
  };
  await open();
  assert.deepEqual(groups.get(2), { windowId: 1, title: 'Personal', tabs: [1] });
  assert.deepEqual(groups.get(3), { windowId: 2, title: 'Arkride', tabs: [2] });
  assert.deepEqual(groups.get(5), { windowId: 1, title: 'Arkride', tabs: [4] });
});

test('cancelling while the tab is being created leaves no ungrouped tab behind', async t => {
  const { groups, removed } = browser(t);
  const controller = new AbortController();
  const opening = openGroupedTab('https://example.test/', controller.signal);
  controller.abort();
  await assert.rejects(opening, { name: 'AbortError' });
  assert.deepEqual(removed, [1]);
  assert.deepEqual([...groups.keys()], [1]);
});

test('failed naming or joining closes only the new tab and does not create a duplicate on join failure', async t => {
  const { open, groups, tabs, tabGroups, removed } = browser(t);
  const update = tabGroups.update;
  tabGroups.update = async () => {
    throw new Error('Naming failed');
  };
  await assert.rejects(open(), /Naming failed/);
  tabGroups.update = update;
  await open();
  const join = tabs.group;
  tabs.group = async options => {
    if ('groupId' in options) throw new Error('Joining failed');
    return join(options);
  };
  await assert.rejects(open(), /Joining failed/);
  assert.deepEqual(removed, [1, 3]);
  assert.deepEqual(groups.get(3)?.tabs, [2]);
});
