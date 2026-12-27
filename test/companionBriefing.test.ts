import assert from 'node:assert/strict';
import { test } from 'node:test';
import { returnBriefing } from '../src/renderer/companionBriefing.ts';
import type { CompanionRow, CompanionState } from '../src/shared/companion.ts';

const idle: CompanionState = { mood: 'idle', workers: 0, others: 0, title: '', detail: '' };
const session: CompanionRow = { ...idle, id: 'a', workerDetails: [], verify: [], todos: [], suggestions: [] };

test('focus clears unseen finishes but the briefing preserves them and uses current questions', () => {
  const away: CompanionState = {
    ...idle,
    awaySince: 100,
    sessions: [
      { ...session, mood: 'completed' },
      { ...session, id: 'b', mood: 'running' },
    ],
  };
  const current: CompanionState = {
    ...idle,
    sessions: [{ ...session, id: 'b', mood: 'waiting' }],
    petEvents: [
      { id: 'old', kind: 'pass', project: 'p', workers: 0, at: 99 },
      { id: 'new', kind: 'fail', project: 'p', workers: 0, at: 101 },
    ],
  };
  assert.equal(returnBriefing(away, current, 60100), '1 waiting · 1 finished · 1 test run failed');
  assert.equal(returnBriefing(away, current, 60099), undefined);
  assert.equal(returnBriefing(away, away, 60100), undefined);
});

test('no empty briefing after an idle absence', () => {
  assert.equal(returnBriefing({ ...idle, awaySince: 100 }, idle, 70000), undefined);
});
