import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { sandboxCommand } from '../src/main/networkSandbox.ts';
import { workerPoolArgs } from '../src/main/workerPool.ts';

// Every process step is bounded, so that a stall fails here instead of holding CI until the job limit.
test('AppContainer descendants cannot reach a TCP listener reachable from ordinary cmd.exe', { skip: process.platform !== 'win32', timeout: 180_000 }, async t => {
  let accepted = 0;
  const server = createServer(socket => {
    accepted++;
    // Reads the request away: closing with it unread would reset the connection.
    socket.resume().end('local-only challenge\r\n');
  });
  t.after(() => {
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const system = join(process.env.SystemRoot!, 'System32');
  // HTTP, not telnet: curl's telnet mode also waits on stdin, which may never close.
  const command = `cmd.exe /d /c curl.exe -q --noproxy * --http0.9 --connect-timeout 20 --max-time 30 http://127.0.0.1:${address.port}/`;
  const control = await promisify(execFile)(join(system, 'cmd.exe'), ['/d', '/c', command], { cwd: system, timeout: 40_000 });
  assert.match(control.stdout, /local-only challenge/);
  const signal = new AbortController().signal;
  assert.match(await sandboxCommand('cmd.exe /d /c echo isolated-child', signal), /isolated-child/);
  await assert.rejects(sandboxCommand(command, signal), /curl: \((7|28)\).*connect/i);
  assert.equal(accepted, 1);
});

test('strict sessions fail closed for alternate execution tools and remote file addresses in every role', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  for (const mode of ['solo', 'team', 'worker']) {
    const file = join(folder, `${mode}.ts`);
    workerPoolArgs(file, [], mode === 'solo' ? null : 'workers.json', true, true);
    // Load the freshly generated per-session extension, not a static fixture.
    const { default: extension } = await import(pathToFileURL(file).href);
    const handlers: Record<string, (event: object, ctx: object) => { block: boolean } | undefined> = {};
    const forbidden = ['bash', 'eval', 'mcp__local__execute', 'lsp', 'debug', 'launch', 'custom_tool', 'unraid_assistant'];
    let active = ['read', 'sandbox_command', 'browser_tab', ...forbidden];
    extension({
      on: (name: string, handler: (typeof handlers)[string]) => (handlers[name] = handler),
      getActiveTools: () => active,
      setActiveTools: (tools: string[]) => (active = tools),
    });
    const ctx = { cwd: folder, agent: { kind: mode === 'worker' ? 'sub' : 'main' } };
    await handlers.session_start!({}, ctx);
    assert.deepEqual(active, mode === 'worker' ? ['read'] : ['read', 'sandbox_command', 'browser_tab']);
    const call = (toolName: string, path = '') => handlers.tool_call!({ toolName, input: { path } }, ctx);
    for (const name of forbidden) assert.equal(call(name)?.block, true, name);
    for (const path of ['../sessions/agent.ts', '.git/config', 'C:\\\\outside.txt', 'ssh://host/project']) assert.equal(call('write', path)?.block, true);
    assert.equal(call('write', 'src/index.ts'), undefined);
    assert.equal(call('write', 'agent://Main'), undefined);
    const edit = (input: string) => handlers.tool_call!({ toolName: 'edit', input: { input } }, ctx);
    assert.equal(edit('@@:open src/index.ts\n@@:find\nhello\n@@:rep\nhi'), undefined);
    assert.equal(edit('@@:open src/index.ts\n@@:open ../outside.ts')?.block, true);
    for (const name of ['sandbox_command', 'browser_tab']) assert.equal(call(name)?.block, mode === 'worker' ? true : undefined);
    for (const path of ['ssh://host/project', 'mcp://remote', 'src;!//remote/share', '\\\\remote\\files']) assert.equal(call('read', path)?.block, true, path);
    for (const path of ['src/local.ts', 'skill://test', 'agent://Main', 'C:\\project\\main.ts']) assert.equal(call('read', path), undefined);
  }
});
