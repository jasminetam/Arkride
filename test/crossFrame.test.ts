import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crossFrameAction } from '../src/extension/crossFrame.ts';

interface Injection {
  target: { allFrames?: boolean; documentIds?: string[] };
  func: (...args: unknown[]) => unknown;
  args?: unknown[];
}

test('frame listings retain parent labels, exclude restricted URLs and pin subsequent reads to the listed document', async t => {
  const tab = 27;
  const signal = new AbortController().signal;
  const origin = 'https://child.test';
  const parent = { length: 3 };
  const child = { parent, top: parent, origin, name: '', innerWidth: 600, innerHeight: 400, scrollY: 0 };
  const blocked = { parent, top: parent, origin: 'chrome-extension://private', name: '' };
  const inline = { parent, top: parent, origin: 'https://parent.test', name: '' };
  Object.assign(parent, { 0: child, 1: blocked, 2: inline, top: parent });
  const iframe = { name: 'order', title: 'Order form', src: `${origin}/old`, contentWindow: child, contentDocument: null };
  const privateFrame = { ...iframe, name: 'private', src: 'chrome-extension://private/a', contentWindow: blocked };
  const details = { name: 'details', title: 'Details', src: '', contentWindow: inline, contentDocument: {} };
  const frames = [iframe, privateFrame, details, { ...iframe, src: 'https://ignored.test/', contentWindow: {} }];
  const button = {
    localName: 'button',
    innerText: 'Save',
    isConnected: true,
    children: [],
    matches: (selector: string) => selector.includes('button'),
    getAttribute: () => null,
    checkVisibility: () => true,
    getBoundingClientRect: () => ({ width: 40, height: 20 }),
  };
  const document = { URL: `${origin}/current`, defaultView: child, title: 'Shop', documentElement: { scrollHeight: 400 }, children: [button], querySelector: () => button };
  Object.assign(button, { ownerDocument: document });
  let removed!: (id: number) => void;
  let current = 'first';
  const executeScript = async ({ target, func, args = [] }: Injection) => {
    if (target.allFrames) {
      Object.assign(globalThis, { window: parent, document: { querySelectorAll: () => frames } });
      const main = { frameId: 0, documentId: 'top', result: func() };
      Object.assign(globalThis, { window: blocked, location: { href: privateFrame.src }, document: { title: 'private' } });
      const restricted = { frameId: 9, documentId: 'secret', result: func() };
      Object.assign(globalThis, { window: inline, location: { href: 'about:srcdoc' }, document: { title: '' } });
      const embedded = { frameId: 11, documentId: 'inline', result: func() };
      Object.assign(globalThis, { window: child, document, location: { href: document.URL, origin } });
      return [main, restricted, embedded, { frameId: 17, documentId: current, result: func() }];
    }
    if (target.documentIds?.[0] !== current) throw new Error('No such document');
    return [{ frameId: 17, documentId: current, result: func(...args) }];
  };
  const onRemoved = { addListener: (listener: typeof removed) => (removed = listener), removeListener() {} };
  Object.assign(globalThis, { self: globalThis, chrome: { tabs: { onRemoved }, scripting: { executeScript } } });
  t.after(() => {
    for (const key of ['self', 'chrome', 'window', 'document', 'location', 'arkridePage']) Reflect.deleteProperty(globalThis, key);
  });
  const listing = await crossFrameAction(tab, { action: 'frames' }, signal);
  const frame = 'frame:17';
  assert.deepEqual(JSON.parse(listing), [
    { frame, name: 'order', title: 'Order form', url: document.URL, accessible: true },
    { name: 'details', title: 'Details', url: '', accessible: true },
  ]);
  assert.match(await crossFrameAction(tab, { action: 'read', frame }, signal), /e1 button "Save"/);
  assert.equal(await crossFrameAction(tab, { action: 'inspect', frame, ref: 'e1' }, signal), 'Save');
  assert.equal(await crossFrameAction(tab, { action: 'inspect', frame, selector: 'button' }, signal), 'Save');
  await assert.rejects(crossFrameAction(tab + 1, { action: 'read', frame }, signal), /expired frame/);
  child.origin = 'https://other.test';
  await assert.rejects(crossFrameAction(tab, { action: 'read', frame }, signal), /origin changed/);
  current = 'second';
  await assert.rejects(crossFrameAction(tab, { action: 'read', frame }, signal), /No such document/);
  removed(tab);
  await assert.rejects(crossFrameAction(tab, { action: 'read', frame }, signal), /expired frame/);
});
