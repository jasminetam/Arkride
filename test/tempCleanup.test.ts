import assert from 'node:assert/strict';
import { link, mkdir, mkdtemp, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { cleanStaleTemp, tempUsage } from '../src/main/tempCleanup.ts';

const day = 24 * 60 * 60 * 1000;

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'arkride-cleanup-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  async function folder(name: string, ...files: string[]) {
    const path = join(root, name);
    await mkdir(path);
    for (const file of files) await writeFile(join(path, file), file === 'done' ? '' : 'fixture');
    return path;
  }
  return { root, folder };
}

test('reports logical bytes for recognized files and only offers stale bytes for cleanup', async t => {
  const { root, folder } = await fixture(t);
  const now = Date.now() + 8 * day;
  await folder('arkride-export-aB1234', 'page.pdf');
  await folder('arkride-setup-Df5678', 'Arkride.command', 'done');
  const recent = await folder('arkride-export-abc123', 'network.har');
  await writeFile(join(recent, 'network.har'), '雪');
  await utimes(join(recent, 'network.har'), new Date(now), new Date(now));
  await folder('arkride-export-abc124', 'page.pdf', 'other');
  await folder('arkride-setup-abc125', 'Arkride.command');
  assert.deepEqual(await tempUsage(root, now), { temporary: 17, eligibleTemporary: 14, incomplete: false });
  await cleanStaleTemp(root, now);
  assert.deepEqual(await tempUsage(root, now), { temporary: 3, eligibleTemporary: 0, incomplete: false });
});

test('reports unavailable temporary storage instead of claiming cleanup succeeded', async t => {
  const { root } = await fixture(t);
  const missing = join(root, 'missing');
  assert.deepEqual(await tempUsage(missing), { temporary: 0, eligibleTemporary: 0, incomplete: true });
  await assert.rejects(cleanStaleTemp(missing), /temporary files/);
});

test('removes only stale single browser exports and completed setup folders', async t => {
  const { root, folder } = await fixture(t);
  for (const [index, file] of ['page.pdf', 'profile.cpuprofile', 'performance.trace.json', 'network.har', 'recording.webm'].entries()) {
    await folder(`arkride-export-aB123${index}`, file);
  }
  await folder('arkride-setup-abc123', 'Arkride.command', 'done');
  await cleanStaleTemp(root, Date.now() + 8 * day);
  assert.deepEqual(await readdir(root), []);
});

test('keeps recent folders, recently edited exports and markers exactly seven days old', async t => {
  const { root, folder } = await fixture(t);
  const recent = await folder('arkride-export-abc123', 'network.har');
  const edited = await folder('arkride-export-abc124', 'page.pdf');
  const setup = await folder('arkride-setup-abc125', 'Arkride.command', 'done');
  const cutoff = new Date(Math.floor(Date.now() / day) * day - day);
  const old = new Date(cutoff.getTime() - day);
  await utimes(join(recent, 'network.har'), old, old);
  await utimes(edited, old, old);
  await utimes(join(setup, 'Arkride.command'), old, old);
  await utimes(join(setup, 'done'), cutoff, cutoff);
  await utimes(setup, old, old);
  assert.deepEqual(await tempUsage(root, cutoff.getTime() + 7 * day), { temporary: 21, eligibleTemporary: 0, incomplete: false });
  await cleanStaleTemp(root, cutoff.getTime() + 7 * day);
  assert.deepEqual(await readdir(recent), ['network.har']);
  assert.deepEqual(await readdir(edited), ['page.pdf']);
  assert.deepEqual((await readdir(setup)).sort(), ['Arkride.command', 'done']);
});

test('preserves ambiguous and unfinished leftovers without removing individual files', async t => {
  const { root, folder } = await fixture(t);
  await folder('arkride-export-1234567', 'page.pdf');
  await folder('arkride-export-abc123', 'page.pdf', 'notes');
  await folder('arkride-export-abc124', 'page.pdf', 'network.har');
  await folder('arkride-export-abc125', 'other.pdf');
  await folder('arkride-setup-abc123', 'Arkride.command');
  const setup = await folder('arkride-setup-abc124', 'Arkride.command', 'done');
  await writeFile(join(setup, 'done'), 'user data');
  async function contents() {
    const names = (await readdir(root)).sort();
    return Promise.all(names.map(async name => [name, (await readdir(join(root, name))).sort()]));
  }
  const before = await contents();
  await cleanStaleTemp(root, Date.now() + 8 * day);
  assert.deepEqual(await contents(), before);
});

test('does not follow linked directories or remove linked files', async t => {
  const { root, folder } = await fixture(t);
  const target = await folder('outside', 'page.pdf');
  await symlink(target, join(root, 'arkride-export-abc123'), 'junction');
  const linked = await folder('arkride-export-abc124');
  await link(join(target, 'page.pdf'), join(linked, 'network.har'));
  const nested = await folder('arkride-export-abc125');
  await symlink(target, join(nested, 'page.pdf'), 'junction');
  assert.deepEqual(await tempUsage(root, Date.now() + 8 * day), { temporary: 0, eligibleTemporary: 0, incomplete: false });
  await cleanStaleTemp(root, Date.now() + 8 * day);
  assert.deepEqual(await readdir(join(root, 'arkride-export-abc123')), ['page.pdf']);
  assert.deepEqual(await readdir(linked), ['network.har']);
  assert.deepEqual(await readdir(nested), ['page.pdf']);
});
