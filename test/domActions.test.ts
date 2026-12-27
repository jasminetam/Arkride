import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { domAction } from '../src/extension/domActions.ts';
import { installPage } from '../src/extension/page.ts';

function page(t: TestContext, document: object) {
  Object.assign(globalThis, { document });
  installPage();
  t.after(() => {
    for (const key of ['document', 'arkridePage', 'chrome', 'self']) Reflect.deleteProperty(globalThis, key);
  });
  return globalThis.arkridePage!;
}

test('inspection masks passwords in live fields, attributes and containers without editing the page', t => {
  const value = 'private';
  const input = { localName: 'input', type: 'text', value, isConnected: true, getAttribute: (name: string) => (name === 'autocomplete' ? 'current-password' : value) };
  const body = {
    isConnected: true,
    innerText: 'a'.repeat(30_000),
    cloneNode() {
      const attributes = new Map([['value', input.value]]);
      return {
        localName: 'body',
        matches: () => false,
        querySelectorAll: (selector: string) => (selector === 'input' ? [{ ...input, removeAttribute: (name: string) => attributes.delete(name) }] : []),
        get outerHTML() {
          return `<body><input value="${attributes.get('value') ?? ''}"></body>`;
        },
      };
    },
  };
  const { dom } = page(t, { body, querySelector: () => input });
  assert.equal(dom({ action: 'inspect', selector: 'input', field: 'value' }), '(hidden)');
  assert.equal(dom({ action: 'inspect', selector: 'input', field: 'attr', name: 'VALUE' }), '(hidden)');
  assert.doesNotMatch(dom({ action: 'inspect', field: 'html' })!, /private/);
  assert.equal(input.value, value);
  assert.equal(dom({ action: 'inspect' })?.length, 20_000);
});

test('frame selection keeps refs scoped, distinguishes hidden from detached, and rejects inaccessible frames', t => {
  const target = { isConnected: true, innerText: 'Inside', checkVisibility: () => false };
  const child = { URL: 'https://example.test/frame', defaultView: { frameElement: { isConnected: true } }, querySelector: () => target };
  Object.assign(target, { ownerDocument: child });
  const frames = [
    { name: 'child', src: child.URL, contentDocument: child },
    { name: 'other', src: 'https://other.test/', contentDocument: null },
  ];
  const { resolveRef, dom } = page(t, { querySelectorAll: () => frames });
  const ref = resolveRef('button', 'child');
  assert.equal(dom({ action: 'inspect', ref }), 'Inside');
  assert.equal(dom({ action: 'wait', ref, state: 'hidden' }), 'Target is hidden.');
  assert.equal(dom({ action: 'wait', ref, state: 'detached' }), null);
  child.defaultView.frameElement.isConnected = false;
  assert.equal(dom({ action: 'wait', ref, state: 'detached' }), 'Target is detached.');
  assert.throws(() => dom({ action: 'inspect', frame: 'other' }), /cross-origin/);
  const listed: { accessible: boolean }[] = JSON.parse(dom({ action: 'frames' })!);
  assert.deepEqual(
    listed.map(item => item.accessible),
    [true, false],
  );
});

test('pushState only permits same-origin history changes', t => {
  const pushed: string[] = [];
  const history = { pushState: (_state: unknown, _title: string, url: string) => pushed.push(url) };
  const { dom } = page(t, { URL: 'https://example.test/a', location: { origin: 'https://example.test' }, defaultView: { history } });
  dom({ action: 'pushState', url: '?next' });
  for (const url of ['//other.test/a', 'javascript:void(0)', 'https://example.test:4430/a']) assert.throws(() => dom({ action: 'pushState', url }), /same-origin/);
  assert.deepEqual(pushed, ['https://example.test/a?next']);
});

test('wait observes subsequent page state without leaving a page-side observer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = { innerText: 'starting' };
  page(t, { body });
  const waiting = Promise.withResolvers<void>();
  const executeScript = async ({ func, args = [] }: { func: (...args: unknown[]) => unknown; args?: unknown[] }) => [{ result: func(...args) }];
  Object.assign(globalThis, {
    self: {
      setTimeout(callback: () => void, delay: number) {
        if (delay === 100) waiting.resolve();
        return setTimeout(callback, delay);
      },
    },
    chrome: { scripting: { executeScript } },
  });
  const result = domAction(3, { action: 'wait', text: 'ready' }, new AbortController().signal);
  await waiting.promise;
  body.innerText = 'now ready';
  t.mock.timers.tick(100);
  assert.equal(await result, 'Text appeared.');
});

test('cancelling between isolated injections prevents the pending mutation', async t => {
  page(t, {});
  const signal = new AbortController();
  const executeScript = t.mock.fn(async () => {
    signal.abort(new Error('stopped'));
    return [];
  });
  Object.assign(globalThis, { self: globalThis, chrome: { scripting: { executeScript } } });
  await assert.rejects(domAction(3, { action: 'fill', selector: 'input', text: 'not sent' }, signal.signal), /stopped/);
  assert.equal(executeScript.mock.callCount(), 1);
});
