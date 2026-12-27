import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { BrowserToolArgs } from '../src/shared/browser.ts';
import { forgetWebmcp, webmcpAction, webmcpEvent } from '../src/extension/webmcp.ts';

const tool = { name: 'lookup', frameId: 'frame', toolId: 'registration', description: 'Find a place', inputSchema: { type: 'object', required: ['query'], properties: { query: { type: 'string' } } } };
const invoke = { action: 'webmcpInvoke', name: 'lookup', arguments: { query: 'private' }, confirm: true } as const;

function fixture(t: TestContext) {
  t.after(() => forgetWebmcp(1));
  const controller = new AbortController();
  const commands: [string, object | undefined][] = [];
  async function send(method: string, params?: object) {
    commands.push([method, params]);
    if (method === 'WebMCP.enable') webmcpEvent(1, 'WebMCP.toolsAdded', { tools: [{ ...tool, stackTrace: 'private' }] });
    return method === 'WebMCP.invokeTool' ? { invocationId: 'ours' } : {};
  }
  const run = (args: BrowserToolArgs) => webmcpAction(1, args, controller.signal, send);
  return { run, controller, commands };
}

test('WebMCP lists schemas and correlates the confirmed invocation without logging arguments or results', async t => {
  const { run, commands } = fixture(t);
  const listing = JSON.parse(await run({ action: 'webmcpList' }));
  assert.deepEqual(listing.tools, [tool]);
  const result = run(invoke);
  await Promise.resolve(); // CDP dispatches events after the invokeTool reply.
  assert.deepEqual(commands, [
    ['WebMCP.enable', undefined],
    ['WebMCP.invokeTool', { frameId: 'frame', toolId: 'registration', input: invoke.arguments }],
  ]);
  webmcpEvent(1, 'WebMCP.toolInvoked', { invocationId: 'ours', toolName: 'lookup', input: 'private' });
  webmcpEvent(1, 'WebMCP.toolResponded', { invocationId: 'other', status: 'Error', errorText: 'private' });
  webmcpEvent(2, 'WebMCP.toolResponded', { invocationId: 'ours', status: 'Canceled' });
  webmcpEvent(1, 'WebMCP.toolResponded', { invocationId: 'ours', status: 'Completed', output: { text: 'private' } });
  assert.deepEqual(JSON.parse(await result).result, { text: 'private' });
  const history = await run({ action: 'webmcpEvents' });
  assert.doesNotMatch(history, /private/);
  assert.deepEqual(JSON.parse(history).events.at(-1), { method: 'WebMCP.toolResponded', invocationId: 'ours', status: 'Completed' });
  for (let i = 0; i < 101; i++) webmcpEvent(1, 'WebMCP.toolInvoked', { invocationId: String(i) });
  const { events } = JSON.parse(await run({ action: 'webmcpEvents' }));
  assert.equal(events.length, 100);
  assert.equal(events[0].invocationId, '1');
});

test('WebMCP rejects missing permission, ambiguous names, replacements and incomplete discovery', async t => {
  const { run, commands } = fixture(t);
  await assert.rejects(run({ action: 'webmcpInvoke', name: 'lookup', arguments: {} }), /permission/);
  await assert.rejects(run(invoke), /webmcpList/);
  await run({ action: 'webmcpList' });
  const other = { ...tool, toolId: 'other', frameId: 'another' };
  webmcpEvent(1, 'WebMCP.toolsAdded', { tools: [other] });
  await assert.rejects(run(invoke), /Ambiguous/);
  webmcpEvent(1, 'WebMCP.toolsRemoved', { tools: [tool] });
  await assert.rejects(run(invoke), /webmcpList/);
  webmcpEvent(1, 'WebMCP.toolsAdded', { tools: [{ ...tool, inputSchema: { description: 'x'.repeat(9000) } }] });
  assert.equal(JSON.parse(await run({ action: 'webmcpList' })).truncated, true);
  await assert.rejects(run(invoke), /truncated/);
  assert.deepEqual(commands, [['WebMCP.enable', undefined]]);
});

test('abort cancels the native invocation even while the command reply is in flight', async t => {
  const { run, controller, commands } = fixture(t);
  await run({ action: 'webmcpList' });
  const pending = run(invoke);
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(commands.at(-1), ['WebMCP.cancelInvocation', { invocationId: 'ours' }]);
});

test('detach releases pending WebMCP calls and invalidates previous listings', async t => {
  const { run } = fixture(t);
  await run({ action: 'webmcpList' });
  const pending = run(invoke);
  await Promise.resolve();
  forgetWebmcp(1);
  await assert.rejects(pending, /detached/);
  await assert.rejects(run(invoke), /webmcpList/);
});

test('unsupported WebMCP reports distinct names only; never submits a declarative form', async t => {
  const modelContextTesting = { listTools: () => [{ name: 'lookup', description: 'private' }] };
  Object.assign(navigator, { modelContextTesting });
  Object.assign(globalThis, {
    document: { querySelectorAll: () => [{ getAttribute: () => 'lookup' }, { getAttribute: () => 'search' }] },
    chrome: { scripting: { executeScript: async ({ func }: { func: () => Promise<unknown> }) => [{ result: await func() }] } },
  });
  t.after(() => {
    Reflect.deleteProperty(navigator, 'modelContextTesting');
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'chrome');
    forgetWebmcp(1);
  });
  const run = async (args: BrowserToolArgs) =>
    JSON.parse(
      await webmcpAction(1, args, new AbortController().signal, async method => {
        assert.equal(method, 'WebMCP.enable');
        throw new Error("'WebMCP.enable' wasn't found");
      }),
    );
  const list = await run({ action: 'webmcpList' });
  assert.equal(list.supported, false);
  assert.equal(list.discovery, 'registered and declarative names only');
  assert.deepEqual(list.tools, [{ name: 'lookup' }, { name: 'search' }]);
  Reflect.deleteProperty(navigator, 'modelContextTesting');
  const forms = await run({ action: 'webmcpList' });
  assert.equal(forms.discovery, 'declarative form names only');
  assert.deepEqual(forms.tools, list.tools);
  assert.equal((await run(invoke)).supported, false);
  assert.equal((await run({ action: 'webmcpEvents' })).supported, false);
});
