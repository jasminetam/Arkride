import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { openPeer, readStatus } from '../src/main/peer.ts';
import type { AppSnapshot } from '../src/shared/types.ts';

function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'arkride-peer-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const folder = join(home, '.devpair');
  mkdirSync(folder);
  const config = join(folder, 'arkride.json');
  writeFileSync(config, JSON.stringify({ host: 'sample-peer' }));
  const session = { title: 'Invented', updatedAt: 42, running: true, needsInput: false };
  const app = {
    projects: [{ id: 'local', name: 'Sample', path: '/private' }],
    sessions: [{ ...session, id: 'private', projectId: 'local', summary: 'private' }],
    settings: { private: true },
    peer: { name: 'other', projects: [] },
  } as unknown as AppSnapshot;
  const projects = [{ name: 'Sample', sessions: [{ ...session, progress: 0 }] }];
  const updates: AppSnapshot['peer'][] = [];
  const connect = (options: Parameters<typeof openPeer>[3]) =>
    openPeer(
      () => app,
      () => 0,
      peer => updates.push(peer),
      { folder, platform: 'win32', env: {}, ...options },
    );
  return { home, config, file: join(folder, 'status.json'), projects, updates, connect };
}

test('only a single safe SSH alias opts in, never an isolated profile', t => {
  const { config, connect, file } = fixture(t);
  assert.equal(connect({ env: { ARKRIDE_DATA: 'isolated' } }), undefined);
  assert.equal(connect({ platform: 'linux' }), undefined);
  const aliases = ['', null, 1, ['peer'], '-V', '_peer', '1peer', 'host -V', 'host;exit', 'user@host', 'host:22', '127.0.0.1', 'peer.local', 'a/b', 'a\\b', 'a\n', 'a\0b', 'é', 'a'.repeat(64)];
  for (const invalid of ['{}', '{', 'null', '{"host":"peer","extra":true}', ...aliases.map(host => JSON.stringify({ host }))]) {
    writeFileSync(config, invalid);
    assert.equal(connect({}), undefined);
  }
  rmSync(config);
  assert.equal(connect({}), undefined);
  assert.equal(existsSync(file), false);
});

test('the local desktop selects the opposite Python command independently of the alias', async t => {
  const { config, connect, updates } = fixture(t);
  const alias = 'A_b-7'.padEnd(63, 'x');
  writeFileSync(config, JSON.stringify({ host: alias }));
  const calls: string[][] = [];
  for (const platform of ['win32', 'darwin'] as const) {
    const link = connect({
      platform,
      async fetch(host, _signal, python) {
        calls.push([host, python]);
        return '{"projects":[]}';
      },
    })!;
    await link.poll();
    link.stop();
  }
  assert.deepEqual(calls, [
    [alias, '/usr/bin/python3'],
    [alias, 'python'],
  ]);
  assert.deepEqual(
    updates.map(peer => peer?.name),
    [alias, alias],
  );
});

test('exports only local display fields, drops invalid or disconnected peers and reconnects without redundant pushes', async t => {
  const { projects, updates, file, connect } = fixture(t);
  const remote = { name: 'sample-peer', projects };
  const text = JSON.stringify({ projects: [{ ...projects[0], path: '/private', sessions: [{ ...projects[0].sessions[0], summary: 'private' }] }] });
  let reply = text;
  const link = connect({
    async fetch() {
      if (reply === 'offline') throw new Error('disconnected');
      return reply;
    },
  })!;
  await link.poll();
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { projects });
  utimesSync(file, 1, 1);
  await link.poll();
  assert.deepEqual(updates, [remote]);
  for (reply of ['offline', '', text, text.replace('"progress":0', '"progress":101'), text]) await link.poll();
  assert.deepEqual(updates, [remote, undefined, remote, undefined, remote]);
  link.stop();
  assert.equal(existsSync(file), false);
});

test('a pending read cannot overlap or restore a peer after quit', async t => {
  const { connect, updates, file } = fixture(t);
  const pending = Promise.withResolvers<string>();
  const signals: AbortSignal[] = [];
  const link = connect({
    fetch(_, signal) {
      signals.push(signal);
      return pending.promise;
    },
  })!;
  const first = link.poll();
  const second = link.poll();
  link.stop();
  pending.resolve('{"projects":[]}');
  await Promise.all([first, second, link.poll()]);
  assert.deepEqual(
    signals.map(signal => signal.aborted),
    [true],
  );
  assert.deepEqual(updates, []);
  assert.equal(existsSync(file), false);
});

test('the remote reader rejects expired heartbeats and accepts renewed ones on its own clock', async t => {
  const { home, file, connect, updates, projects } = fixture(t);
  const read = () =>
    execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', '-c', readStatus], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
    });
  const link = connect({ fetch: async () => read() })!;
  await link.poll();
  utimesSync(file, 1, 1);
  assert.equal(read(), '');
  await link.poll();
  assert.deepEqual(JSON.parse(read()), { projects });
  assert.deepEqual(updates, [{ name: 'sample-peer', projects }]);
  link.stop();
});
