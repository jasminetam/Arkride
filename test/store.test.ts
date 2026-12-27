import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { Store } from '../src/main/store.ts';
import { webCipher } from '../src/main/web.ts';

async function temporaryStore(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  return new Store(folder, webCipher(folder));
}

test('fresh sessions ask for approval and start with workers off', async t => {
  const store = await temporaryStore(t);
  const { defaults } = store.data.settings;
  assert.equal(defaults.approval, 'always-ask');
  assert.equal(defaults.workersOff, true);
});

test('reopening a store preserves explicit permissions and enabled workers', async t => {
  const store = await temporaryStore(t);
  const { defaults } = store.data.settings;
  defaults.approval = 'yolo';
  defaults.workersOff = false;
  defaults.workers = [{ model: 'example/worker', thinking: '' }];
  store.save();

  const reopened = new Store(store.folder, webCipher(store.folder));
  assert.deepEqual(reopened.data.settings.defaults, defaults);
});
