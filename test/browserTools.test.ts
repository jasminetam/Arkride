import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { checkPage, parseArgs } from '../src/extension/args.ts';
import { parseKey } from '../src/extension/keys.ts';
import { installPage } from '../src/extension/page.ts';
import { ToolQueue } from '../src/extension/queue.ts';
import { cancel, run, setControl } from '../src/extension/tools.ts';

test('arguments keep only what the action uses', () => {
  assert.deepEqual(parseArgs({ action: 'click', ref: 'e12', text: 'ignored', tabId: null }), { action: 'click', ref: 'e12' });
  assert.deepEqual(parseArgs({ action: 'hover', x: 0, y: 4.5, tabId: 7 }), { action: 'hover', tabId: 7, x: 0, y: 4.5 });
  assert.deepEqual(parseArgs({ action: 'type', text: '' }), { action: 'type', text: '' });
  assert.deepEqual(parseArgs({ action: 'scroll', deltaY: -300 }), { action: 'scroll', deltaY: -300 });
  assert.deepEqual(parseArgs({ action: 'open', url: 'https://example.com' }), { action: 'open', url: 'https://example.com/' });
  assert.deepEqual(parseArgs({ action: 'select', ref: 'e3', text: 'Japan', accept: true }), { action: 'select', ref: 'e3', text: 'Japan' });
  assert.deepEqual(parseArgs({ action: 'dialog', accept: false, ref: 'e1' }), { action: 'dialog', accept: false });
  assert.deepEqual(parseArgs({ action: 'dialog', accept: true, text: 'Ada' }), { action: 'dialog', accept: true, text: 'Ada' });
  assert.deepEqual(parseArgs({ action: 'close', tabId: 7, url: 'x' }), { action: 'close', tabId: 7 });
});

test('wrong arguments are refused', () => {
  const wrong: unknown[] = [
    null,
    'click',
    {},
    { action: 'eval' },
    { action: 'read', tabId: '7' },
    { action: 'read', tabId: 1.5 },
    { action: 'click' },
    { action: 'click', ref: '#id' },
    { action: 'click', ref: 'e0' },
    { action: 'click', ref: 'e1', x: 1, y: 1 },
    { action: 'click', x: 1 },
    { action: 'click', x: -1, y: 1 },
    { action: 'click', ref: 'e1', button: 'back' },
    ...[0, 1.5, 4].map(count => ({ action: 'click', ref: 'e1', count })),
    { action: 'drag', ref: 'e1', toX: 2 },
    { action: 'drag', toX: 2, toY: 3 },
    { action: 'drag', x: 0, y: 0, toX: -1, toY: 3 },
    { action: 'hover', x: NaN, y: 1 },
    { action: 'type', ref: 'e1' },
    { action: 'press' },
    { action: 'scroll' },
    { action: 'scroll', deltaY: 0 },
    { action: 'scroll', deltaX: 0, deltaY: 0 },
    { action: 'scroll', deltaX: Infinity },
    { action: 'navigate' },
    { action: 'select', text: 'Japan' },
    { action: 'select', ref: 'e1' },
    { action: 'select', x: 1, y: 1, text: 'Japan' },
    { action: 'dialog' },
    { action: 'dialog', accept: 'yes' },
    { action: 'close' },
    { action: 'show' },
    ...['example.com', 'javascript:alert(1)', 'file:///C:/', 'chrome://settings', 'data:text/html,hi'].map(url => ({ action: 'open', url })),
  ];
  for (const input of wrong) assert.throws(() => parseArgs(input), Error, JSON.stringify(input));
});

test('browser actions align the visible pointer with the actual input and release interrupted drags', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls: unknown[][] = [];
  const events: Record<string, unknown>[] = [];
  const tab = { id: 7, windowId: 3, active: true, url: 'https://example.test/', status: 'complete' };
  const released = Promise.withResolvers<void>();
  let interrupt = false;
  Object.assign(globalThis, {
    self: globalThis,
    chrome: {
      storage: { local: { set: async () => {} } },
      tabs: {
        onRemoved: { addListener() {}, removeListener() {} },
        get: async () => tab,
        goForward: async (id: number) => calls.push(['forward', id]),
      },
      debugger: {
        attach: async () => {
          throw new Error('Already attached');
        },
        detach: async () => {},
        sendCommand: async (_target: unknown, method: string, event: Record<string, unknown>) => {
          assert.equal(method, 'Input.dispatchMouseEvent');
          events.push(event);
          if (interrupt && event.type === 'mouseMoved' && event.buttons === 1) cancel(9);
          if (interrupt && event.type === 'mouseReleased') released.resolve();
        },
      },
      scripting: {
        executeScript: async ({ args }: { args?: [string, unknown[]] }) => {
          if (!args || args[0] === 'activity') return [];
          const [name, params] = args;
          calls.push([name, ...params]);
          if (name === 'viewport') return [{ result: { value: { width: 200, height: 100 } } }];
          if (name === 'locate') return [{ result: { value: { x: params[1] ? 20 : 10, y: 30, label: 'e1' } } }];
          return [{ result: { value: 'Japan' } }];
        },
      },
    },
  });
  t.after(async () => {
    setControl(false);
    await nextTurn();
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'self');
  });
  setControl(true);
  const act = async (args: object) => {
    calls.length = events.length = 0;
    const result = run(1, { tabId: 7, ...args });
    // Drain the extension API promises, then advance the page-load poll.
    await nextTurn();
    t.mock.timers.tick(150);
    return result;
  };

  await act({ action: 'forward' });
  assert.deepEqual(calls, [['forward', 7]]);
  await act({ action: 'select', ref: 'e1', text: 'Japan' });
  assert.deepEqual(calls, [
    ['locate', 'e1'],
    ['moveCursor', 10, 30],
    ['locate', 'e1', true],
    ['choose', 'e1', 'Japan'],
  ]);
  await act({ action: 'click', ref: 'e1', button: 'middle', count: 2 });
  assert.deepEqual(
    events.map(({ type, button, buttons, clickCount, x }) => [type, button, buttons, clickCount, x]),
    [
      ['mouseMoved', undefined, undefined, undefined, 20],
      ['mousePressed', 'middle', 4, 1, 20],
      ['mouseReleased', 'middle', 0, 1, 20],
      ['mousePressed', 'middle', 4, 2, 20],
      ['mouseReleased', 'middle', 0, 2, 20],
    ],
  );
  await act({ action: 'scroll', deltaX: -30 });
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { type: 'mouseWheel', x: 100, y: 50, deltaX: -30, deltaY: 0 });

  const drag = { action: 'drag', ref: 'e1', toX: 100, toY: 70 };
  await act(drag);
  const moves = events.filter(event => event.type === 'mouseMoved' && event.buttons === 1);
  assert.ok(moves.some(({ x }) => Number(x) > 20 && Number(x) < 100));
  assert.deepEqual(
    calls.filter(([name, , , instant]) => name === 'moveCursor' && instant),
    moves.map(({ x, y }) => ['moveCursor', x, y, true]),
  );
  assert.deepEqual(events.at(-1), { type: 'mouseReleased', x: 100, y: 70, button: 'left', buttons: 0, clickCount: 1 });

  events.length = 0;
  interrupt = true;
  await assert.rejects(run(9, { ...drag, tabId: 7 }), /cancelled/);
  await released.promise;
  const lastMove = events.at(-2)!;
  assert.equal(lastMove.type, 'mouseMoved');
  assert.deepEqual(events.at(-1), { type: 'mouseReleased', x: lastMove.x, y: lastMove.y, button: 'left', buttons: 0, clickCount: 1 });
});

test('browser pages, extensions and web stores are out of reach', () => {
  for (const url of ['https://example.com/', 'http://localhost:3000/', 'https://chrome.google.com/intl/en/']) checkPage(url);
  for (const url of [
    undefined,
    '',
    'chrome://settings/',
    'edge://extensions/',
    'chrome-extension://abc/index.html',
    'about:blank',
    'https://chromewebstore.google.com/detail/x',
    'https://chrome.google.com/webstore/x',
    'https://microsoftedge.microsoft.com/addons/x',
  ]) {
    assert.throws(() => checkPage(url), /does not let extensions control/, url);
  }
});

test('keys and combinations', () => {
  assert.deepEqual(parseKey('Enter'), { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 0, text: '\r' });
  assert.deepEqual(parseKey('Control+A'), { key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
  assert.deepEqual(parseKey('ctrl+shift+k'), { key: 'K', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 10 });
  assert.deepEqual(parseKey('Meta+a').commands, ['selectAll']);
  assert.equal(parseKey('A').text, 'A');
  assert.equal(parseKey('Shift+1').text, '!');
  assert.deepEqual(parseKey('Control++'), { key: '+', code: 'Equal', windowsVirtualKeyCode: 187, modifiers: 2 });
  assert.equal(parseKey('+').text, '+');
  assert.equal(parseKey('Space').text, ' ');
  assert.equal(parseKey('F12').windowsVirtualKeyCode, 123);
  for (const key of ['', 'Control+', 'Hyper+A', 'Hello', 'F13']) assert.throws(() => parseKey(key), Error, key);
});

test('actions run one at a time; a cancelled one ends and a queued one never starts', async () => {
  const queue = new ToolQueue();
  const log: string[] = [];
  const gate = Promise.withResolvers<void>();
  const first = queue.run(1, async signal => {
    log.push('first');
    await gate.promise;
    signal.throwIfAborted();
    log.push('input after cancel');
  });
  const second = queue.run(2, async () => {
    log.push('second');
  });
  const third = queue.run(3, async () => {
    log.push('third');
    return 'done';
  });
  const cancelled = [assert.rejects(first, /cancelled/), assert.rejects(second, /cancelled/)];
  await new Promise(setImmediate);
  assert.deepEqual(log, ['first']);
  queue.cancel(2);
  await cancelled[1];
  assert.deepEqual(log, ['first']);
  queue.cancel(1);
  assert.equal(await third, 'done');
  gate.resolve();
  await Promise.all(cancelled);
  await new Promise(setImmediate);
  assert.deepEqual(log, ['first', 'third']);
});

test('clearing fails everything waiting and leaves the queue usable', async () => {
  const queue = new ToolQueue();
  const stuck = queue.run(1, () => new Promise(() => {}));
  const waiting = queue.run(2, async () => assert.fail('never starts'));
  const both = Promise.all([assert.rejects(stuck, /off/), assert.rejects(waiting, /off/)]);
  queue.clear('off');
  await both;
  assert.equal(await queue.run(3, async () => 'next'), 'next');
});

test('a password is never returned, also while the page shows it', () => {
  installPage();
  const { fieldValue } = globalThis.arkridePage!;
  const input = (type: string, value: string, autocomplete = '') => ({ localName: 'input', type, value, getAttribute: () => autocomplete }) as unknown as Element;
  assert.equal(fieldValue(input('password', 'hunter2')), '(hidden)');
  assert.equal(fieldValue(input('text', 'hunter2', 'current-password')), '(hidden)');
  assert.equal(fieldValue(input('password', '')), '');
  assert.equal(fieldValue(input('text', 'visible')), 'visible');
});
