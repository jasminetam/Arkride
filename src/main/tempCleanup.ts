import { lstat, readdir, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const week = 7 * 24 * 60 * 60 * 1000;
const exportFiles = ['page.pdf', 'profile.cpuprofile', 'performance.trace.json', 'network.har', 'recording.webm'];

async function cleanFolder(folder: string, kind: string, cutoff: number) {
  const directory = await lstat(folder);
  if (!directory.isDirectory() || !(directory.mtimeMs < cutoff) || (process.getuid && directory.uid !== process.getuid())) return;
  const files = await readdir(folder);
  if (kind === 'export') {
    if (files.length !== 1 || !exportFiles.includes(files[0]!)) return;
  } else if (files.length !== 2 || !files.includes('Arkride.command') || !files.includes('done')) return;

  for (const name of files) {
    const file = await lstat(join(folder, name));
    if (!file.isFile() || file.nlink !== 1 || file.uid !== directory.uid || file.mtimeMs >= cutoff) return;
    if (name === 'done' && file.size !== 0) return;
  }
  // Never recursively delete anything that arrived after inspection.
  for (const name of files) await unlink(join(folder, name));
  await rmdir(folder);
}

export async function cleanStaleTemp(root = tmpdir(), now = Date.now()): Promise<void> {
  const directory = await lstat(root).catch(() => undefined);
  if (!directory?.isDirectory()) return;
  const names = await readdir(root).catch(() => []);
  for (const name of names) {
    const match = /^arkride-(export|setup)-[a-zA-Z0-9]{6}$/.exec(name);
    if (!match) continue;
    // A missing or busy leftover must not block startup or cleanup of other folders.
    await cleanFolder(join(root, name), match[1]!, now - week).catch(() => undefined);
  }
}
