import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { addUsage, createUsageBuckets, type UsageReport } from '../shared/performance.ts';
import type { Entry, Message } from './wire.ts';

// A damaged file without newlines must not turn into one enormous string.
const MAX_LINE = 16 * 1024 * 1024;

async function* entries(file: string): AsyncGenerator<Entry | null> {
  let pending: string | null = '';
  for await (const chunk of createReadStream(file, { encoding: 'utf8' })) {
    let start = 0;
    for (;;) {
      const end = chunk.indexOf('\n', start);
      const part = chunk.slice(start, end === -1 ? undefined : end);
      if (pending !== null) pending = pending.length + part.length > MAX_LINE ? null : pending + part;
      if (end === -1) break;
      if (pending === null || pending.trim()) yield parse(pending);
      pending = '';
      start = end + 1;
    }
  }
  if (pending === null || pending.trim()) yield parse(pending);
}

function parse(line: string | null): Entry | null {
  if (line === null) return null;
  try {
    const entry: Entry = JSON.parse(line);
    return typeof entry?.type === 'string' ? entry : null;
  } catch {
    return null;
  }
}

function validUsage(usage: Message['usage']): usage is NonNullable<Message['usage']> {
  if (!usage) return false;
  const fields = [usage.input, usage.output, usage.cacheRead, usage.cacheWrite, usage.cost?.total];
  return fields.some(value => value !== undefined) && fields.every(value => value === undefined || (Number.isFinite(value) && value >= 0));
}

/** Count calls even on discarded branches and before /clear, but not copies inherited by a fork. */
export async function readPerformance(files: string[], now: number): Promise<UsageReport> {
  const orchestrator = createUsageBuckets(now);
  const workers = createUsageBuckets(now);
  const since = orchestrator[0].at;
  const seen = new Set<string>();
  const paths = new Set<string>();
  let unreadable = 0;

  async function scan(file: string, worker: boolean) {
    if (paths.has(file)) return;
    paths.add(file);
    try {
      if ((await stat(file)).mtimeMs < since) return;
      // The same folder holds omp's own logs, which have no agent.
      let agent = !worker;
      for await (const entry of entries(file)) {
        if (!entry) {
          unreadable++;
          continue;
        }
        if (entry.type === 'session_init' && entry.agent) agent = true;
        if (!agent || entry.type !== 'message') continue;
        const { message } = entry;
        if (typeof message?.role !== 'string') {
          unreadable++;
          continue;
        }
        if (message.role !== 'assistant' || message.synthetic) continue;
        const at = message.timestamp ?? Date.parse(entry.timestamp);
        if (!Number.isFinite(at)) {
          unreadable++;
          continue;
        }
        if (at < since || at > now) continue;
        if (!validUsage(message.usage)) {
          unreadable++;
          continue;
        }
        if (typeof entry.id === 'string' && entry.id) {
          const key = `${entry.timestamp ?? at}:${entry.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
        }
        addUsage(worker ? workers : orchestrator, at, message.usage);
      }
    } catch {
      unreadable++;
    }
  }

  for (const path of files) {
    const file = resolve(path);
    if (paths.has(file)) continue;
    await scan(file, false);
    const folder = file.replace(/\.jsonl$/, '');
    if (folder === file) continue;
    const filesInFolder = await readdir(folder, { recursive: true, withFileTypes: true }).catch(error => {
      if (error.code !== 'ENOENT') unreadable++;
      return [];
    });
    for (const worker of filesInFolder) {
      if (worker.isFile() && worker.name.endsWith('.jsonl')) await scan(join(worker.parentPath, worker.name), true);
    }
  }
  return { orchestrator, workers, unreadable };
}
