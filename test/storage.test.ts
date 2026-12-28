import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { measureStorage } from '../src/main/storage.ts';

const temp = { temporary: 19, eligibleTemporary: 7, incomplete: false };

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'arkride-storage-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

async function file(folder: string, contents: string) {
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'data'), contents);
}

test('counts logical file bytes once per category and only direct eligible snapshots as reclaimable', async t => {
  const root = await fixture(t);
  const workspaces = join(root, 'workspaces');
  const name = '00000000-0000-4000-8000-000000000001.git';
  const unused = join(workspaces, name);
  const retained = join(workspaces, '00000000-0000-4000-8000-000000000002.git');
  const nested = join(workspaces, 'copy', name);
  const unknown = join(workspaces, 'project.git');
  await file(join(unused, 'objects', 'pack'), '123');
  await file(retained, '12345');
  await file(nested, '1234');
  await file(unknown, '12');
  await file(join(root, 'sessions', 'project'), '1234567');
  await file(join(root, 'cache', 'sessions'), 'é');
  await file(root, '1');
  await symlink(retained, join(unused, 'link'), 'junction');
  const eligible = new Set([unused, nested, unknown]);
  assert.deepEqual(await measureStorage(root, eligible, temp), { ...temp, snapshots: 8, eligibleSnapshots: 3, copies: 6, sessions: 7, other: 3 });
});

test('reports partial results without walking a linked profile or losing temporary usage', async t => {
  const root = await fixture(t);
  const profile = join(root, 'profile');
  const linked = join(root, 'linked');
  await file(profile, '123');
  await symlink(profile, linked, 'junction');
  const partial = { ...temp, incomplete: true };
  const empty = { ...partial, snapshots: 0, eligibleSnapshots: 0, copies: 0, sessions: 0, other: 0 };
  assert.deepEqual(await measureStorage(linked, new Set(), temp), empty);
  assert.deepEqual(await measureStorage(join(root, 'missing'), new Set(), temp), empty);
  assert.deepEqual(await measureStorage(profile, new Set(), partial), { ...empty, other: 3 });
});
