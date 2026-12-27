import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { dockedCompanion } from '../src/main/companionBounds.ts';
import { companionDraft } from '../src/main/companionDraft.ts';
import { appendCompanionDraft, beginSend, dropDrafts, editDraft, endSend, readDraft } from '../src/renderer/drafts.ts';

test('the pocket fits a negative display and a perch tracks the owner without crossing the work area', () => {
  const area = { x: -1600, y: 20, width: 1600, height: 940 };
  const owner = { x: -1400, y: 300, width: 900, height: 600 };
  assert.deepEqual(dockedCompanion(area, undefined, 2).bounds, { x: -260, y: 700, width: 260, height: 260 });
  assert.deepEqual(dockedCompanion(area, owner).bounds, { x: -1080, y: 52, width: 260, height: 260 });
  assert.deepEqual(dockedCompanion(area, { ...owner, x: -1200, y: 30 }).bounds, { x: -880, y: 20, width: 260, height: 260 });
});

test('a dropped draft appends without replacing edits or losing an in-flight message on rejection', () => {
  const key = 'native-draft';
  const path = resolve('invented.ts');
  editDraft(key, () => ({ text: 'sending', search: true }));
  const pending = beginSend(key);
  editDraft(key, () => ({ text: 'typing' }));
  appendCompanionDraft(key, companionDraft('more', [path, path], key));
  appendCompanionDraft(key, companionDraft('', [path], key));
  endSend(key, pending);
  assert.equal(readDraft(key).text, 'sending\ntyping\nmore');
  assert.equal(readDraft(key).search, true);
  assert.deepEqual(readDraft(key).files, [{ name: 'invented.ts', path }]);
  dropDrafts(key);
});

test('invalid or partial IPC payloads cannot create drafts', () => {
  for (const paths of [null, {}, ['relative'], [''], [resolve('ok'), 5], Array(33).fill(resolve('file'))]) assert.throws(() => companionDraft('text', paths, undefined));
  assert.throws(() => companionDraft(' ', [], undefined));
  assert.throws(() => companionDraft('message', [], {}));
  assert.throws(() => companionDraft('x'.repeat(65537), [], undefined));
});
