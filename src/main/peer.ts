import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual, promisify } from 'node:util';
import type { AppSnapshot } from '../shared/types.ts';

type Peer = NonNullable<AppSnapshot['peer']>;
type Projects = Peer['projects'];

// Compare against the writer's clock and stat the same file we read across atomic replacements.
export const readStatus = [
  'import os,sys,time,pathlib',
  "f=(pathlib.Path.home()/'.devpair'/'status.json').open('rb')",
  'age=time.time()-os.fstat(f.fileno()).st_mtime',
  "sys.stdout.buffer.write(f.read() if 0<=age<12 else b'')",
].join('; ');
const run = promisify(execFile);

async function fetchStatus(host: string, signal: AbortSignal, python: '/usr/bin/python3' | 'python') {
  const options = ['-T', '-a', '-x', '-oClearAllForwardings=yes', '-oBatchMode=yes', '-oStrictHostKeyChecking=yes', '-oConnectTimeout=2'];
  const { stdout } = await run('ssh', [...options, host, `${python} -I -c "${readStatus}"`], {
    signal,
    timeout: 3500,
    windowsHide: true,
  });
  return stdout;
}

function localProjects({ projects, sessions }: AppSnapshot, progressOf: (id: string) => number | undefined): Projects {
  const groups = new Map<string, Projects[number]>();
  for (const { id, name } of projects) groups.set(id, { name, sessions: [] });
  for (const { id, projectId, title, updatedAt, running, needsInput } of sessions) {
    groups.get(projectId)?.sessions.push({ title, updatedAt, running, needsInput, progress: running ? progressOf(id) : undefined });
  }
  return [...groups.values()];
}

function remoteProjects(text: string): Projects {
  const { projects }: { projects: Projects } = JSON.parse(text);
  if (!Array.isArray(projects)) throw new Error('Missing projects');
  return projects.map(({ name, sessions }) => {
    if (typeof name !== 'string' || !Array.isArray(sessions)) throw new Error('Invalid project');
    return {
      name,
      sessions: sessions.map(({ title, updatedAt, running, needsInput, progress }) => {
        if (typeof title !== 'string' || !Number.isSafeInteger(updatedAt) || typeof running !== 'boolean' || typeof needsInput !== 'boolean') throw new Error('Invalid session');
        if (progress !== undefined && (!Number.isInteger(progress) || progress < 0 || progress > 100)) throw new Error('Invalid progress');
        return { title, updatedAt, running, needsInput, progress };
      }),
    };
  });
}

export function openPeer(
  snapshot: () => AppSnapshot,
  progressOf: (id: string) => number | undefined,
  changed: (peer?: Peer) => void,
  { folder = join(homedir(), '.devpair'), platform = process.platform, env = process.env, fetch = fetchStatus } = {},
) {
  if (env.ARKRIDE_DATA !== undefined || (platform !== 'win32' && platform !== 'darwin')) return;
  const python = platform === 'win32' ? '/usr/bin/python3' : 'python';
  let host: string;
  try {
    const config = JSON.parse(readFileSync(join(folder, 'arkride.json'), 'utf8'));
    if (typeof config?.host !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,62}$/.test(config.host) || Object.keys(config).length !== 1) return;
    host = config.host;
  } catch {
    return;
  }

  const file = join(folder, 'status.json');
  const temp = `${file}.${randomUUID()}.tmp`;
  const controller = new AbortController();
  let busy = false;
  let current: Peer | undefined;
  let published = false;
  return {
    async poll() {
      if (busy || controller.signal.aborted) return;
      busy = true;
      let next: Peer | undefined;
      try {
        const content = JSON.stringify({ projects: localProjects(snapshot(), progressOf) });
        try {
          writeFileSync(temp, content, { mode: 0o600, flag: 'wx' });
          renameSync(temp, file);
        } catch (error) {
          rmSync(temp, { force: true });
          throw error;
        }
        published = true;
        next = { name: host, projects: remoteProjects(await fetch(host, controller.signal, python)) };
      } catch {
        // Offline, stale, unreadable or invalid: keep only this device until the next poll succeeds.
      } finally {
        busy = false;
      }
      if (!controller.signal.aborted && !isDeepStrictEqual(current, next)) {
        current = next;
        changed(next);
      }
    },
    stop() {
      if (controller.signal.aborted) return;
      controller.abort();
      try {
        if (published) rmSync(file, { force: true });
        rmSync(temp, { force: true });
      } catch {
        // A file still open on Windows will expire by its heartbeat.
      }
    },
  };
}
