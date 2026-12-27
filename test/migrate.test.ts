import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { adoptDataFolder, adoptStoreFile, dropWebuiModels } from '../src/main/migrate.ts';
import { Store } from '../src/main/store.ts';

test('what Kulo saved moves to the Arkride names and never replaces newer data', async t => {
  const appData = await mkdtemp(join(tmpdir(), 'arkride-migrate-'));
  t.after(() => rm(appData, { recursive: true, force: true }));
  const folder = join(appData, 'Arkride');
  assert.equal(adoptDataFolder(appData), folder);

  await mkdir(join(appData, 'Kulo'));
  await writeFile(join(appData, 'Kulo', 'kulo.json'), 'old');
  assert.equal(adoptDataFolder(appData), folder);
  assert.equal(await readFile(adoptStoreFile(folder), 'utf8'), 'old');

  // A Kulo run again after the move leaves its own data behind.
  await mkdir(join(appData, 'Kulo'));
  await writeFile(join(folder, 'kulo.json'), 'stale');
  assert.equal(adoptDataFolder(appData), folder);
  assert.equal(await readFile(adoptStoreFile(folder), 'utf8'), 'old');
});

test('Open WebUI models are dropped from saved workers and planner', () => {
  const kept = { model: 'anthropic/claude', thinking: 'high' };
  const webui = { model: 'open-webui/qwen3:8b', thinking: '' };
  assert.deepEqual(dropWebuiModels({ planner: webui, workers: [webui, kept] }), { planner: { model: '', thinking: '' }, workers: [kept] });
  assert.deepEqual(dropWebuiModels({ planner: kept, workers: [webui] }), { planner: kept, workers: [] });
  const session = { planner: kept, workers: [], routing: { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [webui, kept, { model: 'anthropic/other', thinking: '' }] } };
  assert.deepEqual(dropWebuiModels(session).routing.fallbackModels, [kept]);
  assert.deepEqual(dropWebuiModels({ ...session, routing: { ...session.routing, fallbackModels: [webui] } }).routing.fallbackModels, []);
});

test('legacy sessions and archived copies keep their original accounts and fallbacks across Settings changes and restart', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-routing-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const cipher = { encryptStringAsync: () => assert.fail(), decryptStringAsync: () => assert.fail() };
  const defaults = { planner: { model: 'demo/large', thinking: 'high' }, workers: [], approval: 'yolo' };
  const original = { preferredAccounts: { demo: { accountId: 'first' } }, disabledAccounts: { demo: ['blocked'] }, fallbackModels: [{ model: 'other/small', thinking: '' }] };
  const legacy = { preferredAccounts: { demo: { accountId: 'local' } }, fallbackModels: [] };
  const empty = { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] };
  const sessions = [defaults, { ...defaults, routing: empty }, { ...defaults, routing: legacy }];
  const data = { settings: { defaults, ...original }, sessions, archived: [{ sessions }] };
  await writeFile(adoptStoreFile(folder), JSON.stringify(data));
  const store = new Store(folder, cipher);
  store.data.settings.preferredAccounts!.demo!.accountId = 'second';
  store.data.settings.disabledAccounts!.demo!.push('second');
  store.data.sessions[2]!.routing!.disabledAccounts.demo!.push('local');
  store.data.settings.fallbackModels!.length = 0;
  store.save();
  const restored = new Store(folder, cipher).data;
  assert.deepEqual(restored.sessions[0]!.routing, original);
  assert.deepEqual(restored.sessions[1]!.routing, empty);
  assert.deepEqual(restored.sessions[2]!.routing, { ...legacy, disabledAccounts: { demo: ['blocked', 'local'] } });
  const archived = restored.archived[0]!.sessions;
  assert.deepEqual(archived[0]!.routing, original);
  assert.deepEqual(archived[1]!.routing, empty);
  assert.deepEqual(archived[2]!.routing, { ...legacy, disabledAccounts: original.disabledAccounts });
  assert.equal(restored.settings.defaults.routing, undefined);
});
