export interface UsageBucket {
  at: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  requests: number;
  unpriced: number;
}

export interface UsageReport {
  orchestrator: UsageBucket[];
  workers: UsageBucket[];
  unreadable: number;
}

export type UsageMetric = 'tokens' | 'cost';

const hour = 3_600_000;

function emptyBucket(at: number): UsageBucket {
  return { at, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, requests: 0, unpriced: 0 };
}

export function createUsageBuckets(now: number): UsageBucket[] {
  // Keep the current offset even during the second occurrence of a repeated local hour.
  const offset = new Date(now).getTimezoneOffset() * 60_000;
  const current = Math.floor((now - offset) / hour) * hour + offset;
  const count = 30 * 24;
  return Array.from({ length: count }, (_, i) => emptyBucket(current - (count - 1 - i) * hour));
}

export function usageTokens(bucket: UsageBucket): number {
  return bucket.input + bucket.output + bucket.cacheWrite;
}

function positive(value?: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function addUsage(buckets: UsageBucket[], at: number, usage: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } }): void {
  if (!Number.isFinite(at) || !buckets.length) return;
  const bucket = buckets[Math.floor((at - buckets[0].at) / hour)];
  if (!bucket) return;
  const input = positive(usage.input);
  const output = positive(usage.output);
  const cacheRead = positive(usage.cacheRead);
  const cacheWrite = positive(usage.cacheWrite);
  const cost = positive(usage.cost?.total);
  if (!input && !output && !cacheWrite && !cacheRead && !cost) return;
  bucket.input += input;
  bucket.output += output;
  bucket.cacheRead += cacheRead;
  bucket.cacheWrite += cacheWrite;
  bucket.cost += cost;
  bucket.requests++;
  if (!cost) bucket.unpriced++;
}

function accumulate(total: UsageBucket, bucket: UsageBucket): UsageBucket {
  total.input += bucket.input;
  total.output += bucket.output;
  total.cacheRead += bucket.cacheRead;
  total.cacheWrite += bucket.cacheWrite;
  total.cost += bucket.cost;
  total.requests += bucket.requests;
  total.unpriced += bucket.unpriced;
  return total;
}

export function overallUsage(orchestrator: UsageBucket[], workers: UsageBucket[]): UsageBucket[] {
  return orchestrator.map((bucket, i) => accumulate({ ...bucket }, workers[i]));
}

function sumBuckets(buckets: UsageBucket[], start: number, end: number): UsageBucket {
  const total = emptyBucket(buckets[start]?.at ?? 0);
  for (let i = start; i < end; i++) accumulate(total, buckets[i]);
  return total;
}

export function usageTotal(buckets: UsageBucket[]): UsageBucket {
  return sumBuckets(buckets, 0, buckets.length);
}

export function usageRange(buckets: UsageBucket[], days: 1 | 7 | 30): UsageBucket[] {
  if (days === 1) return buckets.slice(-24);
  const periods: UsageBucket[] = [];
  for (let end = buckets.length; end > 0 && periods.length < days; end -= 24) {
    periods.push(sumBuckets(buckets, Math.max(0, end - 24), end));
  }
  return periods.reverse();
}

export function spikeIndexes(buckets: UsageBucket[], metric: UsageMetric): number[] {
  const peaks: number[] = [];
  if (buckets.length < 2) return peaks;
  const values = buckets.map(bucket => (metric === 'cost' ? bucket.cost : usageTokens(bucket)));
  const total = values.reduce((sum, value) => sum + value, 0);
  for (let i = 0; i < values.length; i++) {
    const first = i;
    const value = values[i];
    while (values[i + 1] === value) i++;
    if (!value || values[first - 1] > value || values[i + 1] > value) continue;
    // value >= twice the mean of the other buckets, including idle ones.
    if (value * (values.length + 1) >= 2 * total) peaks.push(first);
  }
  return peaks;
}
