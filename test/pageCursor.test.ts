import assert from 'node:assert/strict';
import { test } from 'node:test';
import { installPage } from '../src/extension/page.ts';

test('the pointer follows a moving ref to the viewport edge and cannot reappear after pagehide', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = new EventTarget();
  const arrow = { style: { transform: '' }, append() {}, setAttribute() {}, getAnimations: () => [] };
  const path = new Map<string, string>();
  let mounted = false;
  const div = () => ({
    style: {},
    attachShadow: () => ({ append() {} }),
    append() {},
    matches: () => false,
    showPopover() {},
    setAttribute() {},
    getAnimations: () => [],
    remove() {
      mounted = false;
    },
  });
  const button = {
    localName: 'button',
    innerText: 'Save',
    children: [],
    isConnected: true,
    matches: (selector: string) => selector.includes('button'),
    checkVisibility: () => true,
    getAttribute: () => null,
    getBoundingClientRect: () => ({ width: 20, height: 20 }),
    getClientRects: () => [{ left: 299, right: 319, top: 179, bottom: 199 }],
    scrollIntoView() {},
  };
  const globals = {
    window: Object.assign(events, { setTimeout }),
    matchMedia: () => ({ matches: true }),
    innerWidth: 320,
    innerHeight: 200,
    scrollY: 0,
    location: { href: 'https://example.test/' },
    document: Object.assign(new EventTarget(), {
      children: [button],
      defaultView: { innerWidth: 320, innerHeight: 200, scrollY: 0 },
      documentElement: { scrollHeight: 200, append: () => (mounted = true) },
      elementFromPoint: () => button,
      querySelector: () => null,
      createElement: div,
      createElementNS: (_ns: string, tag: string) => (tag === 'svg' ? arrow : { setAttribute: path.set.bind(path) }),
    }),
  };
  Object.assign(button, { ownerDocument: globals.document });
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const key of [...Object.keys(globals), 'arkridePage']) Reflect.deleteProperty(globalThis, key);
  });
  installPage();
  const page = globalThis.arkridePage!;
  assert.match(page.read(), /e1 button "Save"/);
  await page.moveCursor(30, 50);
  assert.equal(arrow.style.transform, 'translate(30px, 50px)');
  assert.equal(path.get('transform'), 'scale(1 1)');
  const moved = page.locate('e1', true);
  t.mock.timers.tick(50);
  const { x, y } = await moved;
  assert.equal(arrow.style.transform, `translate(${x}px, ${y}px)`);
  assert.equal(path.get('transform'), 'scale(-1 -1)');
  assert.equal(mounted, true);

  await page.moveCursor(80, 60);
  const pending = page.locate('e1', true);
  events.dispatchEvent(new Event('pagehide'));
  t.mock.timers.tick(50);
  await pending;
  assert.equal(mounted, false);
});
