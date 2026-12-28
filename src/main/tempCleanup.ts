import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const week = 7 * 24 * 60 * 60 * 1000;
const exportFiles = ['page.pdf', 'profile.cpuprofile', 'performance.trace.json', 'network.har', 'recording.webm'];

async function inspectFolder(folder: string, kind: string, cutoff: number, clean: boolean) {
  const directory = await lstat(folder);
  if (!directory.isDirectory() || (process.getuid && directory.uid !== process.getuid())) return;
  let eligible = directory.mtimeMs < cutoff;
  if (clean && !eligible) return;
  const files = await readdir(folder);
  if (kind === 'export') {
    if (files.length !== 1 || !exportFiles.includes(files[0]!)) return;
  } else if (files.length !== 2 || !files.includes('Arkride.command') || !files.includes('done')) return;

  let bytes = 0;
  for (const name of files) {
    const file = await lstat(join(folder, name));
    if (!file.isFile() || file.nlink !== 1 || file.uid !== directory.uid) return;
    if (name === 'done' && file.size !== 0) return;
    eligible &&= file.mtimeMs < cutoff;
    bytes += file.size;
  }
  if (!clean) return { bytes, eligible };
  if (!eligible) return;
  // Never recursively delete anything that arrived after inspection.
  for (const name of files) await unlink(join(folder, name));
  await rmdir(folder);
}

async function scanTemp(root: string, now: number, clean: boolean) {
  const usage = { temporary: 0, eligibleTemporary: 0, incomplete: false };
  const directory = await lstat(root).catch(() => undefined);
  const names = directory?.isDirectory() ? await readdir(root).catch(() => undefined) : undefined;
  if (!names) return { ...usage, incomplete: true };
  for (const name of names) {
    const match = /^arkride-(export|setup)-[a-zA-Z0-9]{6}$/.exec(name);
    if (!match) continue;
    try {
      const result = await inspectFolder(join(root, name), match[1]!, now - week, clean);
      if (!result) continue;
      usage.temporary += result.bytes;
      if (result.eligible) usage.eligibleTemporary += result.bytes;
    } catch {
      usage.incomplete = true;
    }
  }
  return usage;
}

export function tempUsage(root = tmpdir(), now = Date.now()) {
  return scanTemp(root, now, false);
}

export async function cleanStaleTemp(root = tmpdir(), now = Date.now()): Promise<void> {
  const result = await scanTemp(root, now, true);
  if (result.incomplete) throw new Error('Could not check or remove all temporary files.');
}
