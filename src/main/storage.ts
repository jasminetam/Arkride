import fs from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { StorageUsage } from '../shared/storage.ts';
import { SHADOW } from './workspace.ts';

// Electron would otherwise interpret .asar files inside copies as directories.
const { lstat, readdir } = ((process.getBuiltinModule('original-fs') as typeof fs | undefined) ?? fs).promises;

type Category = 'snapshots' | 'copies' | 'sessions' | 'other';
type Entry = { path: string; category: Category; reclaimable: boolean };

export async function measureStorage(folder: string, eligible: ReadonlySet<string>, temp: Pick<StorageUsage, 'temporary' | 'eligibleTemporary' | 'incomplete'>): Promise<StorageUsage> {
  const usage: StorageUsage = { snapshots: 0, copies: 0, sessions: 0, other: 0, eligibleSnapshots: 0, ...temp };
  const root = resolve(folder);
  const workspaces = join(root, 'workspaces');
  const sessions = join(root, 'sessions');
  const pending: Entry[] = [{ path: root, category: 'other', reclaimable: false }];

  async function visit({ path, category, reclaimable }: Entry) {
    const info = await lstat(path);
    if (info.isDirectory()) {
      if (path === sessions) category = 'sessions';
      else if (path === workspaces) category = 'copies';
      else if (category === 'copies' && dirname(path) === workspaces && SHADOW.test(basename(path))) {
        category = 'snapshots';
        reclaimable = eligible.has(path);
      }
      for (const name of await readdir(path)) pending.push({ path: join(path, name), category, reclaimable });
    } else if (path === root) {
      usage.incomplete = true;
    } else if (info.isFile()) {
      usage[category] += info.size;
      if (reclaimable) usage.eligibleSnapshots += info.size;
    }
  }

  function missed() {
    usage.incomplete = true;
  }
  while (pending.length) {
    const batch = pending.splice(-16);
    await Promise.all(batch.map(entry => visit(entry).catch(missed)));
  }
  return usage;
}
