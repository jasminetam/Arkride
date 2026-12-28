import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { dispatch } from '../src/main/browserBridge.ts';
import { measureStorage } from '../src/main/storage.ts';
import { storageHandlers } from '../src/main/storageHandlers.ts';
import { cleanStaleTemp, tempUsage } from '../src/main/tempCleanup.ts';

test('storage waits for startup, rejects overlapping or malformed cleanup and shares refreshed totals', async t => {
  const root = await mkdtemp(join(tmpdir(), 'arkride-storage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const profile = join(root, 'profile');
  const folder = join(root, 'arkride-export-abc123');
  await mkdir(profile);
  await mkdir(folder);
  await writeFile(join(folder, 'page.pdf'), 'example');
  const later = Date.now() + 8 * 86400000;
  const startup = Promise.withResolvers<void>();
  const handlers = storageHandlers({
    ready: startup.promise,
    async measure() {
      return measureStorage(profile, new Set(), await tempUsage(root, later));
    },
    cleanTemporary: () => cleanStaleTemp(root, later),
    cleanSnapshots: () => unlink(join(profile, 'missing')),
  });
  const reading = handlers.storageUsage();
  await assert.rejects(handlers.cleanStorage('temporary'), /busy/);
  await writeFile(join(folder, 'page.pdf'), 'updated export');
  startup.resolve();
  assert.equal((await reading).eligibleTemporary, 14);

  for (const args of [[], [root], ['temporary', root], [{ kind: 'temporary' }]]) {
    await assert.rejects(async () => dispatch(handlers, 'cleanStorage', args), /Invalid storage/);
  }
  await assert.rejects(async () => dispatch(handlers, 'storageUsage', [root]), /no arguments/);
  await assert.rejects(handlers.cleanStorage('snapshots'), { code: 'ENOENT' });
  assert.equal((await handlers.storageUsage()).temporary, 14);
  const cleaned = handlers.cleanStorage('temporary');
  const concurrent = handlers.storageUsage();
  assert.equal((await cleaned).temporary, 0);
  assert.equal(await concurrent, await cleaned);
});
