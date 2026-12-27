import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyModelSettings, changeFallback } from '../src/renderer/sessionPicker.ts';
import { differsFromSettings, effectiveRouting, snapshotRouting } from '../src/shared/sessionRouting.ts';
import type { Assignment, Settings } from '../src/shared/types.ts';

const session: Assignment = {
  planner: { model: 'a/plan', thinking: 'low' },
  workers: [
    { model: 'b/match', thinking: 'high' },
    { model: 'b/other', thinking: 'medium' },
  ],
  approval: 'always-ask',
};
const settings: Settings = {
  ompPath: '',
  maxWorkers: 'auto',
  defaults: {
    planner: { model: 'c/default', thinking: 'high' },
    workers: [
      { model: 'c/first', thinking: 'low' },
      { model: 'b/match', thinking: '' },
    ],
    approval: 'always-ask',
  },
  preferredAccounts: { a: { accountId: 'global' }, b: { accountId: 'other' } },
  disabledAccounts: { a: ['one', 'two'], b: ['three'] },
  fallbackModels: [{ model: 'c/backup', thinking: 'low' }],
  webui: { url: '', model: '', toolIds: [], knowledgeIds: [], webSearch: false, approval: 'ask' },
  workerTokenCheck: 0,
  progressReportMinutes: 0,
  showProgressBars: true,
  desktopNotifications: false,
};

test('legacy assignments keep their models and thinking when initialized from Settings', () => {
  const { planner, workers } = session;
  const { preferredAccounts, disabledAccounts, fallbackModels, ...unset } = settings;
  assert.deepEqual(effectiveRouting(session, settings), { planner, workers, preferredAccounts, disabledAccounts, fallbackModels });
  assert.deepEqual(effectiveRouting(session, unset), { planner, workers, preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] });
});

test('session snapshots stay independent of Settings and each other, including nested choices', () => {
  const source = structuredClone(settings);
  const one = { ...session, routing: snapshotRouting(source) };
  const two = { ...session, routing: snapshotRouting(source) };
  source.preferredAccounts!.a!.accountId = 'changed';
  source.disabledAccounts!.a!.push('global');
  source.fallbackModels![0]!.model = 'c/new';
  one.routing.preferredAccounts.a!.accountId = 'local';
  one.routing.disabledAccounts.a!.push('local');
  one.routing.fallbackModels[0]!.thinking = 'high';
  const { planner, workers } = session;
  assert.deepEqual(effectiveRouting(two, source), { planner, workers, ...snapshotRouting(settings) });
  assert.deepEqual(source.disabledAccounts!.a, ['one', 'two', 'global']);
  assert.equal(source.preferredAccounts!.a!.accountId, 'changed');
  assert.equal(source.fallbackModels![0]!.thinking, 'low');
  const empty = { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] };
  assert.deepEqual(effectiveRouting({ ...session, routing: empty }, source), { planner, workers, ...empty });
});

test('Apply Settings replaces only model choices and routing, then clears the difference', () => {
  const current: Assignment = { ...session, approval: 'yolo', isolated: true, workersOff: true, routing: { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] } };
  assert.equal(differsFromSettings(current, settings), true);
  const applied = applyModelSettings(current, settings);
  assert.equal(applied.approval, 'yolo');
  assert.equal(applied.isolated, true);
  assert.equal(!!applied.workersOff, false);
  assert.deepEqual(applied.planner, settings.defaults.planner);
  assert.deepEqual(applied.workers, settings.defaults.workers);
  assert.deepEqual(applied.routing, snapshotRouting(settings));
  assert.equal(differsFromSettings(applied, settings), false);

  const changed = { ...settings, defaults: { ...settings.defaults, workersOff: true } };
  assert.equal(differsFromSettings(applied, changed), true);
  const updated = applyModelSettings(applied, changed);
  assert.equal(updated.workersOff, true);
  assert.equal(differsFromSettings(updated, changed), false);
  assert.equal(differsFromSettings(applied, settings), false);
});

test('editing an applied session leaves Settings and another applied session unchanged', () => {
  const source = structuredClone(settings);
  const one = applyModelSettings(session, source);
  const two = applyModelSettings(session, source);
  one.planner.thinking = 'low';
  one.workers[0]!.model = 'a/local';
  one.routing!.preferredAccounts.a!.accountId = 'local';
  one.routing!.disabledAccounts.a!.pop();
  one.routing!.fallbackModels[0]!.thinking = 'high';
  assert.deepEqual(source, settings);
  assert.equal(differsFromSettings(two, settings), false);
  assert.equal(differsFromSettings(one, settings), true);
  assert.deepEqual(applyModelSettings(one, source), two);
});

test('fallback edits preserve priority and match complete provider names', () => {
  const first = { model: 'ab/first', thinking: 'low' } as const;
  const last = { model: 'c/last', thinking: 'high' } as const;
  const original = [first, session.planner, last];
  const replacement = { model: 'a/new', thinking: 'medium' } as const;
  const edited = changeFallback(original, 'a', replacement);
  assert.deepEqual(edited, [first, replacement, last]);
  assert.deepEqual(original, [first, session.planner, last]);
  const clear = { model: '', thinking: '' } as const;
  const removed = changeFallback(edited, 'a', clear);
  assert.deepEqual(removed, [first, last]);
  assert.deepEqual(changeFallback(removed, 'a', clear), [first, last]);
  assert.deepEqual(changeFallback(removed, 'a', replacement), [first, last, replacement]);
});

test('Apply Settings ignores approval, isolation and key order but compares every account identity field', () => {
  const a = { email: 'a@example.test', accountId: 'a', orgId: 'org', projectId: 'project' };
  const b = { accountId: 'b' };
  const source = { ...settings, preferredAccounts: { a, b } };
  const routing = snapshotRouting(source);
  routing.preferredAccounts = { b, a: { projectId: 'project', orgId: 'org', accountId: 'a', email: 'a@example.test' } };
  const current: Assignment = { ...source.defaults, approval: 'yolo', isolated: true, workersOff: false, routing };
  assert.equal(differsFromSettings(current, source), false);
  for (const key of Object.keys(a)) {
    routing.preferredAccounts.a = { ...a, [key]: 'changed' };
    assert.equal(differsFromSettings(current, source), true, key);
  }
  routing.preferredAccounts = { a, c: b };
  assert.equal(differsFromSettings(current, source), true);
});

test('Apply Settings compares disabled identities as sets per provider and restores the defaults', () => {
  const routing = snapshotRouting(settings);
  const current = { ...settings.defaults, routing };
  routing.disabledAccounts = { b: ['three'], a: ['two', 'one', 'one'], c: [] };
  assert.equal(differsFromSettings(current, settings), false);
  routing.disabledAccounts = { a: ['one', 'three'], b: ['two'] };
  assert.equal(differsFromSettings(current, settings), true);
  routing.disabledAccounts = {};
  assert.equal(differsFromSettings(current, settings), true);
  const applied = applyModelSettings(current, settings);
  assert.deepEqual(applied.routing!.disabledAccounts, settings.disabledAccounts);
  assert.equal(differsFromSettings(applied, settings), false);
  assert.equal(differsFromSettings(applied, { ...settings, disabledAccounts: {} }), true);
});

test('Apply Settings compares ordered model choices, thinking and whether workers are enabled', () => {
  const source = { ...settings, fallbackModels: session.workers };
  const current = { ...source.defaults, routing: snapshotRouting(source) };
  assert.equal(differsFromSettings(current, source), false);
  assert.equal(differsFromSettings({ ...current, workersOff: true }, source), true);
  assert.equal(differsFromSettings({ ...current, planner: { ...current.planner, thinking: 'low' } }, source), true);
  assert.equal(differsFromSettings({ ...current, workers: [...current.workers].reverse() }, source), true);
  assert.equal(differsFromSettings(current, { ...source, fallbackModels: [...source.fallbackModels].reverse() }), true);
  current.routing.fallbackModels[0]!.thinking = '';
  assert.equal(differsFromSettings(current, source), true);
});
