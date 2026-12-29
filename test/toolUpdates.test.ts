import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { toolUpdates } from '../src/main/toolUpdates.ts';

async function fixture(t: TestContext) {
  const cwd = await mkdtemp(join(tmpdir(), 'arkride-tools-'));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const files = { user: join(cwd, 'user.json'), project: join(cwd, 'project.json') };
  await writeFile(join(cwd, 'package.json'), JSON.stringify({ dependencies: { '@sample/ext': '^1.0.0', local: 'file:../local', git: 'github:sample/git' } }));
  const list = {
    npm: ['@sample/ext', 'local', 'git', '--force'].map(name => ({ name, version: '1.0.0', path: join(cwd, 'node_modules', name) })),
    marketplace: ['user', 'project'].map(scope => ({ id: 'demo@store', scope, entries: [{ version: '1.0.0' }] })),
  };
  const writes: string[] = [];
  const state = { reloads: 0, version: '2.0.0', fail: false };
  async function run(args: string[]) {
    const command = args.join(' ');
    if (command === 'plugin list --json') return JSON.stringify(list);
    if (command === 'update --check') return `Current version: 1.0.0\nNew version available: ${state.version}`;
    if (command === '--version') return `omp/${state.version}`;
    if (command.endsWith(' --dry-run')) return `[dry-run] Would upgrade demo@store (${args[4]}): 1.0.0 -> 3.0.0`;
    writes.push(command);
    if (command === 'update') return '';
    if (command === 'plugin upgrade @sample/ext --json') {
      if (state.fail) throw new Error('private installer output');
      return JSON.stringify({ upgraded: '@sample/ext', to: state.version, changed: true });
    }
    return `Upgraded demo@store (${args[4]}) to 3.0.0`;
  }
  const check = (ids: string[] | null = null, runner = run) =>
    toolUpdates(
      'fixture',
      cwd,
      files,
      ids,
      () => {
        state.reloads++;
      },
      runner,
      async name => {
        assert.equal(name, '@sample/ext');
        return state.version;
      },
    );
  return { check, writes, state, files };
}

test('checking is read-only; upgrading one scoped plugin leaves its namesake and other tools alone', async t => {
  const { check, writes, state } = await fixture(t);
  const rows = await check();
  assert.deepEqual(
    rows.filter(row => row.status === 'manual').map(row => row.name),
    ['local', 'git', '--force'],
  );
  assert.deepEqual(writes, []);
  assert.equal(state.reloads, 0);
  const project = rows.find(row => row.scope === 'project')!;
  const result = await check([project.id, '--force']);
  assert.deepEqual(writes, ['plugin upgrade demo@store --scope project']);
  assert.deepEqual(
    result.filter(row => row.status === 'updated').map(row => [row.name, row.scope, row.current]),
    [['demo@store', 'project', '3.0.0']],
  );
  assert.equal(state.reloads, 1);
});

test('all applies each checked version, replacing omp last and notifying sessions once', async t => {
  const { check, writes, state } = await fixture(t);
  const ids = (await check()).filter(row => row.status === 'available').map(row => row.id);
  const result = await check(ids);
  assert.deepEqual(writes, ['plugin upgrade @sample/ext --json', 'plugin upgrade demo@store --scope user', 'plugin upgrade demo@store --scope project', 'update']);
  assert.deepEqual(
    result.filter(row => row.status === 'updated').map(row => row.current),
    ['2.0.0', '2.0.0', '3.0.0', '3.0.0'],
  );
  assert.equal(state.reloads, 1);
});

test('stale version IDs cannot approve a newer release and a failed installation does not block other updates', async t => {
  const { check, writes, state } = await fixture(t);
  const ids = (await check()).filter(row => row.latest === '2.0.0').map(row => row.id);
  state.version = '2.1.0';
  const next = await check(ids);
  assert.deepEqual(writes, []);
  state.fail = true;
  const result = await check(next.filter(row => row.status === 'available').map(row => row.id));
  assert.equal(result.find(row => row.name === '@sample/ext')?.status, 'error');
  assert.equal(result.find(row => row.kind === 'omp')?.status, 'updated');
  assert.ok(!JSON.stringify(result).includes('private installer output'));
  assert.equal(state.reloads, 1);
});

test('MCP-only apply reloads sessions once without upgrading omp or plugins', async t => {
  const { check, writes, state, files } = await fixture(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ version: '1.1.0' }));
  await writeFile(files.user, JSON.stringify({ mcpServers: { sample: { command: 'npx', args: ['sample@1.0.0'] } } }));
  const server = (await check()).find(row => row.kind === 'mcp')!;
  assert.equal(server.status, 'available');
  const rows = await check([server.id]);
  assert.equal(rows.find(row => row.kind === 'mcp')?.status, 'updated');
  assert.deepEqual(JSON.parse(await readFile(files.user, 'utf8')).mcpServers.sample.args, ['sample@1.1.0']);
  assert.equal(state.reloads, 1);
  assert.deepEqual(writes, []);
});

test('reject concurrent changes and release the lock even on invalid CLI output', async t => {
  const { check, writes, state } = await fixture(t);
  const pending = check([], async () => 'invalid');
  await assert.rejects(check(['other']), /already in progress/);
  assert.deepEqual(
    (await pending).map(row => row.status),
    ['error', 'error'],
  );
  const result = await check(null, async args => (args[0] === 'update' ? 'Current version: 2.0.0\nAlready up to date' : '{"npm":[],"marketplace":[]}'));
  assert.equal(result[0].status, 'current');
  assert.deepEqual(writes, []);
  assert.equal(state.reloads, 0);
});
