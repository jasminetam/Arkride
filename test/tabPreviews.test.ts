import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { connectSocket } from '../src/extension/bridge.ts';
import { initTabIds, publicId } from '../src/extension/tabIds.ts';
import * as tools from '../src/extension/tools.ts';
import { BROWSER_PREVIEW_MAX_LENGTH } from '../src/shared/browserPreview.ts';

async function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const removed = new Set<(tabId: number) => void>();
  const attached: number[] = [];
  const detached: number[] = [];
  const captures: { tabId: number; params: object; reply: PromiseWithResolvers<{ data: string }> }[] = [];
  const reads = new Map<number, PromiseWithResolvers<void>>();
  Object.assign(globalThis, {
    self: globalThis,
    createImageBitmap: async () => ({ width: 480, height: 300, close() {} }),
    chrome: {
      storage: { local: { set: async () => {} }, session: { get: async () => ({ tabOffset: 1000 }) } },
      tabs: {
        onRemoved: { addListener: removed.add.bind(removed), removeListener: removed.delete.bind(removed) },
        get: async (id: number) => ({ id, url: id === 3 ? 'chrome://settings/' : 'https://example.test/' }),
      },
      debugger: {
        attach: async ({ tabId }: { tabId: number }) => {
          if (tabId === 4) throw new Error('Already attached');
          attached.push(tabId);
        },
        detach: async ({ tabId }: { tabId: number }) => detached.push(tabId),
        sendCommand: async ({ tabId }: { tabId: number }, method: string, params: object) => {
          if (method === 'Page.captureScreenshot') {
            const reply = Promise.withResolvers<{ data: string }>();
            captures.push({ tabId, params, reply });
            return reply.promise;
          }
        },
      },
      scripting: {
        executeScript: async ({ target, args }: { target: { tabId: number }; args?: unknown[] }) => {
          if (args?.[0] === 'read') await reads.get(target.tabId)?.promise;
          return [{ result: { value: 'Page text' } }];
        },
      },
    },
  });
  t.after(() => {
    tools.stop();
    tools.setControl(false);
    Reflect.deleteProperty(globalThis, 'chrome');
    Reflect.deleteProperty(globalThis, 'self');
    Reflect.deleteProperty(globalThis, 'createImageBitmap');
  });
  await initTabIds();
  tools.setControl(true);
  const read = (id: number, tabId: number) => tools.run(id, { action: 'read', tabId: publicId(tabId) });
  return { attached, detached, captures, reads, removed, read };
}

test('fast reads return before their frames and route late frames to their own public tabs only', async t => {
  const { attached, detached, captures, read } = await setup(t);
  const sent: unknown[] = [];
  const socket = { readyState: WebSocket.OPEN, bufferedAmount: 0, send: (data: string) => sent.push(JSON.parse(data)) } as unknown as WebSocket;
  const message = (body: object) => socket.onmessage!(new MessageEvent('message', { data: JSON.stringify(body) }));
  const connection = connectSocket(socket, 'test', () => {}, tools);
  message({ ready: true });
  await connection;
  await read(1, 1);
  assert.deepEqual(attached, []);
  message({ previews: true });
  await assert.rejects(read(2, 3), /does not let extensions control/);
  await read(3, 4);
  await Promise.all([read(4, 1), read(5, 2)]);
  await nextTurn();
  assert.deepEqual(attached, [1, 2]);
  assert.deepEqual(
    captures.map(frame => frame.tabId),
    [1, 2],
  );
  assert.deepEqual(captures[0].params, { format: 'webp', quality: 55, captureBeyondViewport: false });
  captures[1].reply.resolve({ data: 'c2Vjb25k' });
  captures[0].reply.resolve({ data: 'Zmlyc3Q=' });
  await nextTurn();
  assert.deepEqual(sent, [{ preview: { id: 5, tabId: 1002, webp: 'c2Vjb25k' } }, { preview: { id: 4, tabId: 1001, webp: 'Zmlyc3Q=' } }]);
  t.mock.timers.tick(500);
  assert.deepEqual(detached.sort(), [1, 2]);
  Object.assign(socket, { bufferedAmount: BROWSER_PREVIEW_MAX_LENGTH });
  await read(6, 1);
  await nextTurn();
  captures[2].reply.resolve({ data: 'Y29uZ2VzdGVk' });
  await nextTurn();
  assert.equal(sent.length, 2);
  message({ previews: false });
  await read(7, 1);
  assert.deepEqual(attached, [1, 2, 1]);
});

test('rapid actions on one tab share the capture slot without relabelling stale pixels', async t => {
  const { captures, read } = await setup(t);
  const ids: number[] = [];
  tools.setPreviews(frame => ids.push(frame.id));
  await read(1, 1);
  await nextTurn();
  await read(2, 1);
  await read(3, 1);
  await nextTurn();
  assert.equal(captures.length, 1);
  captures[0].reply.resolve({ data: 'b2xk' });
  await nextTurn();
  captures[1].reply.resolve({ data: 'bmV3' });
  await nextTurn();
  assert.deepEqual(ids, [3]);
});

test('hiding previews preserves a tool debugger session and its held input', async t => {
  const { attached, detached, captures } = await setup(t);
  const frames: string[] = [];
  tools.setPreviews(frame => frames.push(frame.webp));
  const action = tools.run(1, { action: 'keyDown', key: 'Control', tabId: publicId(1) });
  await nextTurn();
  assert.equal(captures.length, 1);
  tools.setPreviews(null);
  captures[0].reply.resolve({ data: 'hidden' });
  t.mock.timers.tick(300);
  await action;
  await tools.run(2, { action: 'keyUp', key: 'Control', tabId: publicId(1) });
  assert.deepEqual(attached, [1]);
  assert.deepEqual(detached, []);
  assert.deepEqual(frames, []);
  tools.stop();
  assert.deepEqual(detached, [1]);
});

test('live capture drops oversized frames, never queues behind a busy screenshot and sends a final frame', async t => {
  const { captures, reads, read } = await setup(t);
  const frames: string[] = [];
  reads.set(1, Promise.withResolvers<void>());
  const action = read(7, 1);
  await nextTurn();
  tools.setPreviews(frame => frames.push(frame.webp));
  await nextTurn();
  t.mock.timers.tick(1000);
  await nextTurn();
  assert.equal(captures.length, 1);
  captures[0].reply.resolve({ data: 'x'.repeat(BROWSER_PREVIEW_MAX_LENGTH + 4) });
  await nextTurn();
  t.mock.timers.tick(167);
  await nextTurn();
  captures[1].reply.resolve({ data: 'live' });
  await nextTurn();
  reads.get(1)!.resolve();
  await action;
  await nextTurn();
  captures[2].reply.resolve({ data: 'ZmluYWw=' });
  await nextTurn();
  assert.deepEqual(frames, ['live', 'ZmluYWw=']);
  t.mock.timers.tick(1000);
  await nextTurn();
  assert.equal(captures.length, 3);
});

test('cancellation, closing, hiding, control off and disconnect all discard pending frames', async t => {
  const { captures, detached, removed, read } = await setup(t);
  const frames: string[] = [];
  for (const stop of [
    () => tools.cancel(9),
    () => {
      for (const listener of removed) listener(1);
    },
    () => tools.setPreviews(null),
    () => tools.setControl(false),
    () => tools.stop(),
  ]) {
    tools.setControl(true);
    tools.setPreviews(frame => frames.push(frame.webp));
    await read(9, 1);
    await nextTurn();
    stop();
    captures.at(-1)!.reply.resolve({ data: 'late' });
    await nextTurn();
  }
  assert.deepEqual(detached, [1, 1, 1, 1, 1]);
  assert.deepEqual(frames, []);
});
