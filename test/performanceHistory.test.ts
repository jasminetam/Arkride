import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readPerformance } from '../src/main/performance.ts';
import { overallUsage, usageTotal } from '../src/shared/performance.ts';

const now = Date.parse('2025-06-01T12:30:00Z');
const hour = 3_600_000;
const init = JSON.stringify({ type: 'session_init', agent: 'task' });
const call = (id: string, at: number, usage: object) =>
  JSON.stringify({ type: 'message', id, timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: 'private message', usage } });

test('performance counts calls across resets, forks and nested workers without returning content', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  t.after(() => rm(folder, { recursive: true }));
  const main = join(folder, 'main.jsonl');
  const fork = join(folder, 'fork.jsonl');
  const copied = call('a', now - hour, { input: 12, cacheRead: 5, cost: { total: 0.25 } });
  await writeFile(main, [copied, '{"type":"reset_boundary"}', call('b', now, { output: 4 }), '{"type":"message","message":{"role":"user","usage":{"input":500}}}'].join('\r\n'));
  await writeFile(fork, [copied, call('a', now, { output: 7 })].join('\n'));
  await mkdir(join(folder, 'main', 'Alpha'), { recursive: true });
  await writeFile(join(folder, 'main', 'Alpha.jsonl'), `${init}\n${call('c', now, { input: 2, cacheWrite: 3 })}`);
  await writeFile(join(folder, 'main', 'Alpha', 'Beta.jsonl'), `${init}\n${call('d', now, { output: 8, cost: { total: 0.5 } })}`);
  await writeFile(join(folder, 'main', 'log.jsonl'), call('log', now, { output: 100 }));

  const report = await readPerformance([main, main, fork], now);
  assert.equal(report.unreadable, 0);
  const { orchestrator, workers } = report;
  const at = orchestrator[0].at;
  assert.equal(orchestrator.at(-2)!.input, 12);
  assert.deepEqual(usageTotal(orchestrator), { at, requests: 3, input: 12, output: 11, cacheRead: 5, cacheWrite: 0, cost: 0.25, unpriced: 2 });
  assert.deepEqual(usageTotal(workers), { at, requests: 2, input: 2, output: 8, cacheRead: 0, cacheWrite: 3, cost: 0.5, unpriced: 1 });
  const overall = overallUsage(orchestrator, workers);
  assert.equal(overall.at(-1)!.output, 19);
  assert.deepEqual(usageTotal(overall), { at, requests: 5, input: 14, output: 19, cacheRead: 5, cacheWrite: 3, cost: 0.75, unpriced: 3 });
  assert.ok(!JSON.stringify(report).includes('private message'));
});

test('performance skips stale files but still reads recent worker calls and filters by message time', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  t.after(() => rm(folder, { recursive: true }));
  const main = join(folder, 'main.jsonl');
  const old = new Date(now - 721 * hour);
  await writeFile(main, 'stale broken line');
  await utimes(main, old, old);
  await mkdir(join(folder, 'main'));
  const recent = JSON.stringify({ type: 'message', message: { role: 'assistant', timestamp: now, usage: { input: 3 } } });
  await writeFile(join(folder, 'main', 'Alpha.jsonl'), [init, call('a', old.getTime(), { input: 30 }), recent, call('b', now + 1, { input: 60 })].join('\n'));
  const report = await readPerformance([main], now);
  assert.equal(report.unreadable, 0);
  assert.equal(usageTotal(report.workers).input, 3);
  assert.equal(usageTotal(report.orchestrator).requests, 0);
});

test('missing files, malformed entries and interrupted writes leave other usage intact and visibly incomplete', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  t.after(() => rm(folder, { recursive: true }));
  const main = join(folder, 'main.jsonl');
  const missing = join(folder, 'missing.jsonl');
  await writeFile(main, ['null', call('a', now, { input: 'wrong' }), call('b', now, { output: 6 }), '{"type":"mess'].join('\n'));
  const report = await readPerformance([missing, main, missing], now);
  assert.equal(report.unreadable, 4);
  assert.equal(usageTotal(report.orchestrator).output, 6);
  assert.equal(usageTotal(report.workers).requests, 0);
});
