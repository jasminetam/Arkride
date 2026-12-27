import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserToolContent } from '../shared/browser.ts';
import { validWebm } from '../shared/browserWebm.ts';

const maxBytes = 32 * 1024 * 1024;
const exportsByAction: Record<string, { kind: string; filename: string }> = {
  pdf: { kind: 'pdf', filename: 'page.pdf' },
  profileStop: { kind: 'cpuprofile', filename: 'profile.cpuprofile' },
  traceStop: { kind: 'trace', filename: 'performance.trace.json' },
  harStop: { kind: 'har', filename: 'network.har' },
  recordStop: { kind: 'webm', filename: 'recording.webm' },
};

function decode(data: string, kind: string) {
  // Buffer's base64 decoder silently skips invalid characters. Check size and alphabet before allocating.
  if (Buffer.byteLength(data, 'base64') > maxBytes) throw new Error('Browser export exceeds 32 MiB');
  if (!data.length || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new Error('Invalid browser export encoding');
  const bytes = Buffer.from(data, 'base64');
  if (data.endsWith('=') && bytes.subarray(-(bytes.length % 3)).toString('base64') !== data.slice(-4)) throw new Error('Invalid browser export padding');
  if (kind === 'pdf') {
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('Invalid browser PDF');
  } else if (kind === 'webm') {
    if (!validWebm(bytes)) throw new Error('Invalid browser WebM');
  } else {
    try {
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
      throw new Error('Invalid browser export JSON');
    }
  }
  return bytes;
}

/** Only a matching export request may turn a browser reply into a local file. */
export async function browserResult(action: string, content: BrowserToolContent[], signal: AbortSignal): Promise<BrowserToolContent[]> {
  if (typeof action !== 'string' || !Object.hasOwn(exportsByAction, action)) return content;
  const spec = exportsByAction[action]!;
  signal.throwIfAborted();
  const prefix = `arkride-export:${spec.kind}:`;
  const block = content[0];
  if (content.length !== 1 || block?.type !== 'text' || !block.text.startsWith(prefix)) throw new Error('Unexpected browser export result');
  const bytes = decode(block.text.slice(prefix.length), spec.kind);
  const directory = await mkdtemp(join(tmpdir(), 'arkride-export-'));
  try {
    const path = join(directory, spec.filename);
    await writeFile(path, bytes, { mode: 0o600, flag: 'wx', signal });
    signal.throwIfAborted();
    return [{ type: 'text', text: path }];
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
