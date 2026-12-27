import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PetEvents } from '../src/main/petEvents.ts';

const first = { record: { id: 'private-session', projectId: 'p1' }, agents: [{ meta: { id: 'main', status: 'running' } }, { meta: { id: 'private-worker', status: 'waiting' } }] };
const second = { record: { id: 'other', projectId: 'p2' }, agents: [] };
const start = (command: string, toolName = 'bash') => ({ type: 'tool_execution_start' as const, toolCallId: 'private-call', toolName, args: { command } });
const end = (exitCode?: number, isError = false, toolName = 'bash') => ({
  type: 'tool_execution_end' as const,
  toolCallId: 'private-call',
  toolName,
  isError,
  result: { details: { exitCode }, content: [{ type: 'text', text: 'private-output: tests passed!' }] },
});

test('parallel commands keep their own evidence; only a green rerun of the edited failing suite marks a bug fix', () => {
  const events = new PetEvents(() => {});
  const suite = start('node --test private-file.ts');
  events.observe(first, 'main', suite);
  const original = events.recent;
  events.observe(second, 'main', suite);
  events.observe(second, 'main', end(0));
  events.observe(first, 'main', end(1));
  events.observe(first, 'main', start('', 'edit'));
  events.observe(first, 'main', end(undefined, false, 'edit'));
  events.observe(first, 'main', start('npm test'));
  events.observe(first, 'main', end(0));
  events.observe(first, 'main', suite);
  events.observe(first, 'main', end(0));
  events.observe(first, 'main', end(0));
  assert.deepEqual(
    events.recent.map(e => `${e.project}:${e.kind}:${e.workers}`),
    ['p1:test:1', 'p2:test:0', 'p2:pass:0', 'p1:fail:1', 'p1:test:1', 'p1:pass:1', 'p1:test:1', 'p1:pass:1', 'p1:bug:1'],
  );
  assert.deepEqual(original, events.recent.slice(0, 1));
  assert.doesNotMatch(JSON.stringify(events.recent), /private/);
});

test('quoted examples, compound commands, dry runs, errors, missing exit codes and interruptions never award success', () => {
  const events = new PetEvents(() => {});
  for (const command of ['echo npm test', 'npm test || true', 'git commit -m example; echo ok', 'git commit --dry-run', 'npm publish --dry-run']) {
    events.observe(first, 'main', start(command));
    events.observe(first, 'main', end(0));
  }
  for (const command of ['git commit -m fix', 'gh release create v2', 'pytest']) {
    for (const result of [end(0, true), end(1), end()]) {
      events.observe(first, 'main', start(command));
      events.observe(first, 'main', result);
    }
  }
  events.observe(first, 'main', start('pytest'));
  events.observe(first, 'main', 'stop');
  events.observe(first, 'main', end(0));
  assert.deepEqual(
    events.recent.map(e => e.kind),
    ['test', 'fail', 'test', 'fail', 'test', 'test'],
  );
});

test('only actual compactions, refusals with a reply, conflicting merges, and completed commands produce cues', () => {
  const events = new PetEvents(() => {});
  const observe = events.observe.bind(events, first, 'main');
  observe({ type: 'auto_compaction_end', skipped: true, result: {} });
  observe({ type: 'manual_compaction_end', aborted: true, result: {} });
  observe({ type: 'manual_compaction_end', result: {} });
  observe('limit');
  observe('limit');
  observe('answered');
  observe('answered');
  observe(start('git merge topic'));
  observe({ ...end(1), result: { details: { exitCode: 1 }, content: [{ type: 'text', text: 'CONFLICT (content): Merge conflict in private.ts' }] } });
  observe(start('git commit -m private'));
  observe(end(0));
  observe(start('gh release create v1'));
  observe({ ...end(0), result: { details: { exitCode: 0, wallTimeMs: 35000 } } });
  assert.deepEqual(
    events.recent.map(e => e.kind),
    ['compact', 'limit', 'recovery', 'conflict', 'commit', 'long', 'release'],
  );
  for (let i = 0; i < 80; i++) observe('complete');
  assert.equal(events.recent.length, 64);
  assert.equal(new Set(events.recent.map(e => e.id)).size, 64);
  events.clear();
  assert.deepEqual(events.recent, []);
});
