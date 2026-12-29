import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addUsage, createUsageBuckets, overallUsage, spikeIndexes, usageRange, usageTokens, usageTotal } from '../src/shared/performance.ts';

const hour = 3_600_000;
const current = new Date(2026, 5, 17, 14).getTime();
const now = current + 43 * 60_000;

test('the window includes the current local hour and assigns boundaries only once', () => {
  const buckets = createUsageBuckets(now);
  const start = current - 719 * hour;
  assert.equal(buckets.length, 720);
  assert.equal(buckets[0].at, start);
  assert.equal(buckets[719].at, current);
  for (const at of [NaN, Infinity, start - 1, current + hour]) addUsage(buckets, at, { input: 99 });
  addUsage(buckets, start, { input: 1 });
  addUsage(buckets, current - 1, { input: 2 });
  addUsage(buckets, current, { input: 3 });
  assert.equal(buckets[0].input, 1);
  assert.equal(buckets[718].input, 2);
  assert.equal(buckets[719].input, 3);
  assert.equal(usageTotal(buckets).requests, 3);
});

test('overall usage adds both roles without changing them, counting cache reads as tokens or inferring absent estimates', () => {
  const orchestrator = createUsageBuckets(now);
  const workers = createUsageBuckets(now);
  addUsage(workers, now, { input: 10, output: 2, cacheRead: 100, cacheWrite: 4, cost: { total: 0.25 } });
  addUsage(orchestrator, now, { input: 1, cost: { total: 0 } });
  addUsage(workers, now - hour, { cacheRead: 6 });
  addUsage(orchestrator, now, { input: -2, output: 3, cacheRead: Infinity, cacheWrite: NaN, cost: { total: -1 } });
  addUsage(workers, now, { input: 0, output: 0, cost: { total: NaN } });
  addUsage(orchestrator, now - hour, { cacheRead: 5, cacheWrite: 1, cost: { total: 0.5 } });
  for (const days of [1, 7, 30] as const) {
    const main = usageRange(orchestrator, days);
    const team = usageRange(workers, days);
    const total = usageTotal(overallUsage(main, team));
    const at = current - (days * 24 - 1) * hour;
    assert.deepEqual(usageTotal(main), { at, input: 1, output: 3, cacheRead: 5, cacheWrite: 1, cost: 0.5, requests: 3, unpriced: 2 });
    assert.deepEqual(usageTotal(team), { at, input: 10, output: 2, cacheRead: 106, cacheWrite: 4, cost: 0.25, requests: 2, unpriced: 1 });
    assert.deepEqual(total, { at, input: 11, output: 5, cacheRead: 111, cacheWrite: 5, cost: 0.75, requests: 5, unpriced: 3 });
    assert.equal(usageTokens(total), 21);
  }
});

test('combined spikes follow aligned periods, not the union of role peaks', () => {
  const orchestrator = createUsageBuckets(now);
  const workers = createUsageBuckets(now);
  addUsage(orchestrator, now - 24 * hour, { input: 10, cost: { total: 1 } });
  addUsage(workers, now, { output: 2, cost: { total: 4 } });
  const main = usageRange(orchestrator, 7);
  const team = usageRange(workers, 7);
  const overall = overallUsage(main, team);
  assert.deepEqual(spikeIndexes(main, 'cost'), [5]);
  assert.deepEqual(spikeIndexes(team, 'tokens'), [6]);
  assert.deepEqual(spikeIndexes(overall, 'tokens'), [5]);
  assert.deepEqual(spikeIndexes(overall, 'cost'), [6]);
});

test('the last day stays hourly; longer ranges end at the same hour without losing or double counting requests', () => {
  const buckets = createUsageBuckets(now);
  for (const hoursAgo of [719, 168, 167, 24, 23, 0]) addUsage(buckets, now - hoursAgo * hour, { output: hoursAgo + 1 });
  const day = usageRange(buckets, 1);
  assert.equal(day.length, 24);
  assert.equal(day[0].at, current - 23 * hour);
  assert.equal(day[0].output, 24);
  assert.equal(day[23].output, 1);
  const week = usageRange(buckets, 7);
  assert.deepEqual(
    week.map(bucket => bucket.output),
    [168, 0, 0, 0, 0, 25, 25],
  );
  assert.equal(week[0].at, current - 167 * hour);
  assert.deepEqual(week[6], usageTotal(day));
  const month = usageRange(buckets, 30);
  assert.equal(month.length, 30);
  assert.deepEqual(usageTotal(month), usageTotal(buckets));
  assert.equal(month[0].output, 720);
});

test('each metric uses its own peaks and includes exactly twice the other buckets’ mean', () => {
  const buckets = createUsageBuckets(now).slice(-3);
  buckets[0].cost = 4;
  buckets[0].input = 2;
  buckets[1].cost = 2;
  buckets[1].cacheWrite = 4;
  buckets[2].cost = 2;
  buckets[2].output = 2;
  assert.deepEqual(spikeIndexes(buckets, 'tokens'), [1]);
  assert.deepEqual(spikeIndexes(buckets, 'cost'), [0]);
  buckets[0].cost = 3.99;
  assert.deepEqual(spikeIndexes(buckets, 'cost'), []);
});

test('spikes include isolated bursts, collapse plateaus and exclude flat series and rising shoulders', () => {
  const buckets = createUsageBuckets(now);
  function peaks(...values: number[]) {
    return spikeIndexes(
      values.map((input, i) => ({ ...buckets[i], input })),
      'tokens',
    );
  }
  assert.deepEqual(peaks(), []);
  assert.deepEqual(peaks(3), []);
  assert.deepEqual(peaks(0, 0, 0), []);
  assert.deepEqual(peaks(3, 3, 3), []);
  assert.deepEqual(peaks(0, 3, 0), [1]);
  assert.deepEqual(peaks(0, 3, 3, 0), [1]);
  assert.deepEqual(peaks(0, 3, 3, 4, 0, 0, 0, 0), [3]);
  assert.deepEqual(peaks(4, 0, 0, 4), [0, 3]);
});
