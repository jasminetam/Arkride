import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { runInNewContext } from 'node:vm';
import { forgetReact, reactAction } from '../src/extension/reactDiagnostics.ts';
import type { BrowserToolArgs } from '../src/shared/browser.ts';

interface Hook {
  inject(): number;
  onCommitFiberRoot(renderer: number, root: object): void;
}

function fixture(t: TestContext, origin = 'https://example.test') {
  const tabId = 29;
  const controller = new AbortController();
  const world: EventTarget & { __REACT_DEVTOOLS_GLOBAL_HOOK__?: Hook } = new EventTarget();
  Object.assign(world, { top: world });
  const updates = new Set<(id: number, change: { status: string }) => void>();
  const removed: string[] = [];
  let source = '';
  const send = async (method: string, params?: object) => {
    if (method === 'Page.addScriptToEvaluateOnNewDocument') {
      assert(params && 'source' in params && typeof params.source === 'string');
      source = params.source;
      return { identifier: 'registration' };
    }
    assert.equal(method, 'Page.reload');
    runInNewContext(source, { window: world, location: { origin } });
    for (const update of updates) update(tabId, { status: 'complete' });
  };
  const chrome = {
    tabs: { get: async () => ({ url: 'https://example.test/' }), onUpdated: { addListener: updates.add.bind(updates), removeListener: updates.delete.bind(updates) } },
    debugger: {
      sendCommand: async (_target: object, method: string, { identifier }: { identifier: string }) => {
        assert.equal(method, 'Page.removeScriptToEvaluateOnNewDocument');
        removed.push(identifier);
      },
    },
    scripting: { executeScript: async ({ func, args }: { func: (...args: unknown[]) => unknown; args: unknown[] }) => [{ result: func(...args) }] },
  };
  Object.assign(globalThis, { chrome, window: world });
  t.after(() => {
    forgetReact(tabId);
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'window');
  });
  const run = (action: BrowserToolArgs['action'], nodeId?: number) => reactAction(tabId, { action, nodeId }, controller.signal, send);
  return { run, world, updates, removed, tabId };
}

test('React reports stable ids, work and Suspense across alternate fibers without recording props or state', async t => {
  const { run, world, removed, updates, tabId } = fixture(t);
  await assert.rejects(run('reactTree'), /reactEnable/);
  await run('reactEnable');
  assert.deepEqual(removed, ['registration']);
  assert.equal(updates.size, 0);
  const hook = world.__REACT_DEVTOOLS_GLOBAL_HOOK__!;
  const renderer = hook.inject();
  const counter = { tag: 0, type: { name: 'Counter' }, flags: 1, memoizedProps: { label: 'secret' }, memoizedState: { value: 'secret' }, child: { tag: 13, memoizedState: {} } };
  const root = { current: { child: counter as object | null } };
  hook.onCommitFiberRoot(renderer, root);
  const tree = await run('reactTree');
  assert.doesNotMatch(tree, /secret|label/);
  const { nodeId } = JSON.parse(tree).nodes[0];
  assert.equal(JSON.parse(await run('reactSuspense'))[0].parentId, nodeId);
  const alternate = { ...counter, alternate: counter, child: { tag: 13, memoizedState: null } };
  root.current.child = alternate;
  hook.onCommitFiberRoot(renderer, root);
  hook.onCommitFiberRoot(renderer, root);
  assert.equal(JSON.parse(await run('reactRenders')).nodes[0].renders, 2);
  assert.equal(JSON.parse(await run('reactInspect', nodeId)).propCount, 1);
  assert.equal(JSON.parse(await run('reactSuspense'))[0].suspense, 'resolved');
  root.current.child = null;
  hook.onCommitFiberRoot(renderer, root);
  await assert.rejects(run('reactInspect', nodeId), /Unknown React node/);
  forgetReact(tabId);
  assert.equal(world.__REACT_DEVTOOLS_GLOBAL_HOOK__, undefined);
});

test('an existing DevTools hook is never replaced or removed', async t => {
  const { run, world } = fixture(t);
  const existing = { inject: () => 1, onCommitFiberRoot() {} };
  world.__REACT_DEVTOOLS_GLOBAL_HOOK__ = existing;
  await assert.rejects(run('reactEnable'), /DevTools/);
  assert.equal(world.__REACT_DEVTOOLS_GLOBAL_HOOK__, existing);
});

test('a redirect to a different origin does not acquire the hook', async t => {
  const { run, world, removed } = fixture(t, 'https://other.test');
  await assert.rejects(run('reactEnable'), /document changed/);
  assert.equal(world.__REACT_DEVTOOLS_GLOBAL_HOOK__, undefined);
  assert.deepEqual(removed, ['registration']);
});
