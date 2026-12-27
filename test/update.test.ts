import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { codeChanged, installUpdate, newerBuild } from '../src/main/update.ts';

test('macOS keeps sessions running when the disk image disappears before opening', { skip: process.platform !== 'darwin' }, async t => {
  const release = await mkdtemp(join(tmpdir(), 'arkride-update-'));
  t.after(() => rm(release, { recursive: true, force: true }));
  const build = { builtAt: 2, setup: join(release, 'missing.dmg') };
  let stopped = false;
  await assert.rejects(
    installUpdate(
      build,
      'installed',
      async () => {
        stopped = true;
      },
      () => assert.fail('An installed app should not relaunch itself'),
    ),
    /\/usr\/bin\/open/,
  );
  assert.equal(stopped, false);
});

test('a stamp without folders, as a public build carries, has no update', async () => {
  const own = { builtAt: 1 };
  assert.equal(newerBuild(own, 'source'), null);
  assert.equal(newerBuild(own, 'installed'), null);
  assert.equal(newerBuild(own, 'portable'), null);
  assert.equal(await codeChanged(own, 'source'), false);
});

test('source mode notices code changed since the build', async t => {
  const repo = await mkdtemp(join(tmpdir(), 'arkride-update-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const lib = join(repo, 'src', 'lib');
  const file = join(lib, 'a.ts');
  await mkdir(lib, { recursive: true });
  await mkdir(join(repo, 'test'));
  await writeFile(file, '');

  const builtAt = Date.now() - 60_000;
  const own = { builtAt, repo };
  const before = new Date(builtAt - 60_000);
  const settle = () => Promise.all([file, lib, join(repo, 'src')].map(path => utimes(path, before, before)));
  await settle();
  assert.equal(await codeChanged(own, 'source'), false);

  await writeFile(join(repo, 'test', 'a.test.ts'), '');
  assert.equal(await codeChanged(own, 'source'), false);

  await writeFile(file, 'edited');
  assert.equal(await codeChanged(own, 'source'), true);
  assert.equal(await codeChanged(own, 'installed'), false);
  assert.equal(await codeChanged(own, 'portable'), false);

  await settle();
  await rm(file);
  assert.equal(await codeChanged(own, 'source'), true);

  // Someone else built since: that build has the change.
  await mkdir(join(repo, 'dist'));
  await writeFile(join(repo, 'dist', 'build.json'), JSON.stringify({ builtAt: Date.now() + 1000, repo }));
  assert.equal(await codeChanged(own, 'source'), false);
});
