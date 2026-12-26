import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { chooseRoot, listRoots, pickedRoot, rootFolder, scanRoots, selectedRoot } from '../src/main/liveRoots.ts';

/** A project like a real one: several app folders side by side, a zip at the top, snapshots and backups. */
function fixture(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'arkride-roots-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));
  const base = join(folder, 'project');
  const write = (file: string, content: string, seconds: number) => {
    const path = join(base, ...file.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    utimesSync(path, seconds, seconds);
  };
  write('release.zip', 'zip', 5000);
  write('game/index.html', '<h1>game</h1>', 3000);
  write('game/server.js', '', 2900);
  write('game/live/snap/index.html', '<h1>snap</h1>', 4000);
  write('game-backup/index.html', '<h1>old</h1>', 1000);
  write('site/package.json', JSON.stringify({ scripts: { preview: 'vite preview', dev: 'vite' }, dependencies: { vite: '7' } }), 2000);
  write('a/b/c/index.html', '', 500);
  write('a/b/c/d/index.html', '', 6000);
  write('node_modules/x/index.html', '', 7000);
  write('.hidden/index.html', '', 7000);
  write('build/index.html', '', 7000);
  return { folder, base, write };
}

test('lists app folders, newest first, nested ones last', async t => {
  const { base } = fixture(t);
  const roots = await scanRoots(base);
  assert.deepEqual(
    roots.map(({ relative, nested }) => [relative, nested]),
    [
      ['', false],
      ['game', false],
      ['site', false],
      ['game-backup', false],
      ['a/b/c', false],
      ['game/live/snap', true],
    ],
  );
  const [top, game, site] = roots;
  assert.deepEqual({ ...top, modified: 0 }, { path: base, relative: '', kinds: [], modified: 0, commands: [], static: false, nested: false });
  assert.deepEqual(game, { path: join(base, 'game'), relative: 'game', kinds: ['index.html', 'server.js'], modified: 3000_000, commands: ['node server.js'], static: true, nested: false });
  assert.deepEqual(site!.commands, ['npm install', 'npm run dev', 'npm run preview']);
  assert.equal(site!.static, false);
  assert.equal(chooseRoot(roots), 'game', 'the newest folder that is not a snapshot inside another');
  assert.equal(chooseRoot(roots, 'site'), 'site');
  assert.equal(chooseRoot(roots, 'gone'), 'game');
  assert.equal(await selectedRoot(base), join(base, 'game'));
  assert.equal(await selectedRoot(base, 'site'), join(base, 'site'));
  assert.equal(await selectedRoot(base, 'gone'), join(base, 'game'));
});

test('suggests commands from what the folder has', async t => {
  const { base, write } = fixture(t);
  write('site/node_modules/vite/package.json', '{}', 1);
  write('game/package.json', JSON.stringify({ scripts: { start: 'node server.js' } }), 1);
  write('django/manage.py', '', 1);
  const roots = await scanRoots(base);
  const commands = Object.fromEntries(roots.map(root => [root.relative, root.commands]));
  assert.deepEqual(commands.site, ['npm run dev', 'npm run preview']);
  assert.deepEqual(commands.game, ['npm start']);
  assert.deepEqual(commands.django, ['python manage.py runserver 127.0.0.1:8000']);
});

test('chooses the base when it is an app itself', async t => {
  const { base, write } = fixture(t);
  write('index.html', '', 1);
  const { roots, selected } = await listRoots(base);
  assert.deepEqual(roots[0]!.kinds, ['index.html']);
  assert.equal(selected, '');
});

test('keeps a chosen folder without markers, only inside the base', async t => {
  const { folder, base } = fixture(t);
  const picked = await pickedRoot(base, join(base, 'a', 'b'));
  assert.equal(picked, 'a/b');
  const { roots, selected } = await listRoots(base, picked);
  assert.equal(selected, 'a/b');
  assert.deepEqual(roots.find(root => root.relative === 'a/b')?.kinds, []);
  assert.equal((await listRoots(base, 'a/b/c/d')).selected, 'a/b/c/d', 'deeper than the scan when chosen');
  await assert.rejects(pickedRoot(base, folder), /Choose a folder inside/);
  for (const relative of ['..', 'game/../..', 'game\\..', '/game', 'missing']) await assert.rejects(rootFolder(base, relative), relative);
  assert.equal(await rootFolder(base, ''), base);
});
