import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { mcpUpdates } from '../src/main/mcpUpdates.ts';

function fixture(t: TestContext, user: object, project?: object) {
  const dir = mkdtempSync(join(tmpdir(), 'arkride-mcp-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const files = { user: join(dir, 'user.json'), project: join(dir, 'project.json') };
  writeFileSync(files.user, JSON.stringify(user));
  if (project) writeFileSync(files.project, JSON.stringify(project));
  return files;
}

test('MCP checks official registries and updates only the selected pin, retaining secrets and other settings', async t => {
  const server = { command: 'npx.cmd', args: ['-y', '@demo/tool@1.9.0', '--token', 'secret', 'other@1.0.0'], env: { TOKEN: 'secret' }, headers: { Key: 'secret' }, enabled: false, timeout: 25 };
  const user = { disabledServers: ['tool'], extra: 42, mcpServers: { tool: server } };
  const project = { mcpServers: { tool: { command: 'uvx', args: ['--from', 'demo-tool[cli]==2.1', 'tool', '--fast'] } } };
  const files = fixture(t, user, project);
  const calls: unknown[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push([url, init.redirect]);
    return Response.json({ version: '1.10.0', info: { version: '2.1.1' } });
  });
  const rows = await mcpUpdates(files, null);
  assert.deepEqual(calls, [
    ['https://registry.npmjs.org/%40demo%2Ftool/latest', 'error'],
    ['https://pypi.org/pypi/demo-tool/json', 'error'],
  ]);
  assert.deepEqual(
    rows.map(row => [row.scope, row.status, row.current, row.latest]),
    [
      ['user', 'available', '1.9.0', '1.10.0'],
      ['project', 'available', '2.1', '2.1.1'],
    ],
  );
  assert.ok(!JSON.stringify(rows).includes('secret'));
  assert.equal(readFileSync(files.user, 'utf8'), JSON.stringify(user));
  const result = await mcpUpdates(files, [rows[1].id]);
  assert.deepEqual(
    result.map(row => row.status),
    ['available', 'updated'],
  );
  assert.equal(readFileSync(files.user, 'utf8'), JSON.stringify(user));
  assert.deepEqual(JSON.parse(readFileSync(files.project, 'utf8')).mcpServers.tool.args, ['--from', 'demo-tool[cli]==2.1.1', 'tool', '--fast']);
  const updated = await mcpUpdates(files, [rows[0].id]);
  assert.deepEqual(
    updated.map(row => row.status),
    ['updated', 'current'],
  );
  const saved = JSON.parse(readFileSync(files.user, 'utf8'));
  assert.equal(saved.extra, 42);
  assert.deepEqual(saved.disabledServers, ['tool']);
  assert.deepEqual(saved.mcpServers.tool, { ...server, args: ['-y', '@demo/tool@1.10.0', '--token', 'secret', 'other@1.0.0'] });
});

test('MCP never probes floating, custom, remote or ambiguous launch sources', async t => {
  const files = fixture(t, {
    mcpServers: {
      remote: { url: 'https://secret.invalid' },
      custom: { command: 'node', args: ['tool@1.0.0'] },
      registry: { command: 'npx', args: ['private@1.0.0'], env: { NPM_CONFIG_REGISTRY: 'secret' } },
      floating: { command: 'npx', args: ['tool@latest', 'other@1.0.0'] },
      unpinned: { command: 'uvx', args: ['tool'] },
      option: { command: 'uvx', args: ['--index-url', 'secret', 'tool==1.2.3'] },
      path: { command: 'npx', args: ['../secret@1.0.0'] },
      prerelease: { command: 'uvx', args: ['tool==1.3rc1'] },
    },
  });
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const rows = await mcpUpdates(files, null);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(rows.length, 8);
  assert.ok(rows.every(row => row.status === 'manual' && row.detail));
  assert.ok(!JSON.stringify(rows).includes('secret'));
});

test('MCP failures stay local and a newer installed pin never rolls back', async t => {
  const user = {
    mcpServers: {
      bad: { command: 'npx', args: ['bad@1.0.0'] },
      offline: { command: 'npx', args: ['missing@1.0.0'] },
      ahead: { command: 'npx', args: ['tool@10.0.0'] },
      equal: { command: 'uvx', args: ['tool@2.1'] },
    },
  };
  const files = fixture(t, user);
  writeFileSync(files.project, '{secret');
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url.includes('/missing/')) throw new Error('secret');
    return Response.json({ version: url.includes('/bad/') ? '2.0.0 --secret' : '9.9.9', info: { version: '2.1.0' } });
  });
  const rows = await mcpUpdates(files, null);
  assert.deepEqual(
    rows.map(row => row.status),
    ['error', 'error', 'current', 'current', 'error'],
  );
  assert.ok(!JSON.stringify(rows).includes('secret'));
  await mcpUpdates(
    files,
    rows.map(row => row.id),
  );
  assert.equal(readFileSync(files.user, 'utf8'), JSON.stringify(user));
  assert.equal(readFileSync(files.project, 'utf8'), '{secret');
});

test('MCP rejects stale releases and rechecks arguments after the registry responds', async t => {
  const server = { command: 'uvx', args: ['tool@1.0.0'] };
  const user = { mcpServers: { tool: server } };
  const files = fixture(t, user);
  let version = '2.0.0';
  let edit = false;
  t.mock.method(globalThis, 'fetch', async () => {
    if (edit) {
      server.args.push('--changed');
      writeFileSync(files.user, JSON.stringify(user));
    }
    return Response.json({ info: { version } });
  });
  const [row] = await mcpUpdates(files, null);
  version = '3.0.0';
  const [changed] = await mcpUpdates(files, [row.id]);
  assert.equal(changed.status, 'available');
  assert.equal(readFileSync(files.user, 'utf8'), JSON.stringify(user));
  edit = true;
  const [stale] = await mcpUpdates(files, [changed.id]);
  assert.equal(stale.status, 'error');
  assert.equal(readFileSync(files.user, 'utf8'), JSON.stringify(user));
});
