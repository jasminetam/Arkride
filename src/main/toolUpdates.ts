import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { promisify, stripVTControlCharacters } from 'node:util';
import type { ToolUpdate } from '../shared/types.ts';
import type { McpFiles } from './mcp.ts';
import { latestNpm, mcpUpdates, newer, semver } from './mcpUpdates.ts';

const execute = promisify(execFile);
type Run = (args: string[]) => Promise<string>;

function command(omp: string, cwd: string): Run {
  return async args => {
    const { stdout } = await execute(omp, args, { cwd, windowsHide: true, timeout: 120_000, maxBuffer: 8 << 20 });
    return stripVTControlCharacters(stdout).trim();
  };
}

interface Plugin {
  id?: string;
  scope?: string;
  entries?: { version?: string }[];
  name?: string;
  path?: string;
  version?: string;
}

// omp lists linked and git plugins alongside npm packages. Check its recorded source before looking up a name on npm.
async function registryInstall(path: string | undefined, name: string) {
  if (!path || !isAbsolute(path)) return false;
  const modules = name.startsWith('@') ? dirname(dirname(path)) : dirname(path);
  if (basename(modules) !== 'node_modules' || path !== join(modules, name)) return false;
  const manifest = JSON.parse(await readFile(join(dirname(modules), 'package.json'), 'utf8'));
  const source = manifest.dependencies?.[name];
  return typeof source === 'string' && (/^[~^]?\d+\.\d+\.\d+$/.test(source) || source === 'latest' || source === '*');
}

function identify(row: ToolUpdate, ...source: unknown[]) {
  const key = createHash('sha256')
    .update(JSON.stringify([row.name, row.scope, row.current, row.latest, ...source]))
    .digest('hex');
  row.id = `${row.kind}:${key}`;
}

async function builtins(omp: string, run: Run, ids: string[] | null): Promise<ToolUpdate> {
  const row: ToolUpdate = { id: 'omp', kind: 'omp', name: 'omp and built-in tools', status: 'error' };
  try {
    const check = await run(['update', '--check']);
    if (check.includes('is installed and kept up to date by')) return { ...row, status: 'manual', detail: 'Update omp with its installer.' };
    row.current = /^Current version: (\S+)/m.exec(check)?.[1];
    if (row.current && check.includes('Already up to date')) return { ...row, status: 'current' };
    row.latest = /^New version available: (\S+)/m.exec(check)?.[1];
    if (!row.current || !row.latest) return { ...row, detail: 'Unrecognized omp update result.' };
    identify(row, omp);
    if (!ids?.includes(row.id)) return { ...row, status: 'available' };
    await run(['update']);
    // Managed installations can refuse the update with a successful exit code.
    const installed = (await run(['--version'])).replace(/^omp\//, '');
    if (installed !== row.latest) return { ...row, status: 'manual', detail: 'Could not confirm the new version. Check omp with its installer.' };
    return { ...row, status: 'updated', current: installed };
  } catch {
    return { ...row, detail: row.latest ? 'Could not update omp.' : 'Could not check omp for updates.' };
  }
}

async function plugins(omp: string, cwd: string, run: Run, ids: string[] | null, latest: typeof latestNpm): Promise<ToolUpdate[]> {
  let npm: Plugin[], marketplace: Plugin[];
  try {
    ({ npm, marketplace } = JSON.parse(await run(['plugin', 'list', '--json'])));
    if (!Array.isArray(npm) || !Array.isArray(marketplace)) throw new Error('Invalid plugin list');
  } catch {
    return [{ id: 'plugins', kind: 'plugin', name: 'omp plugins', status: 'error', detail: 'Could not list installed plugins.' }];
  }
  const rows: ToolUpdate[] = [];
  // Upgrade one at a time: plugins share a manifest and lockfile.
  for (const entry of npm) rows.push(await check(entry, false));
  for (const entry of marketplace) rows.push(await check(entry, true));
  return rows;

  async function check(entry: Plugin, market: boolean): Promise<ToolUpdate> {
    const name = market ? entry?.id : entry?.name;
    const scope = market ? entry?.scope : 'user';
    const current = market ? entry?.entries?.[0]?.version : entry?.version;
    if (typeof name !== 'string' || (scope !== 'user' && scope !== 'project') || typeof current !== 'string') {
      return { id: `invalid:${rows.length}`, kind: 'plugin', name: typeof name === 'string' ? name : 'Unknown plugin', status: 'manual', detail: 'Missing plugin name, scope or version.' };
    }
    const row: ToolUpdate = { id: '', kind: 'plugin', name, scope, current, status: 'manual' };
    identify(row, omp, cwd, entry.path);
    const args = ['plugin', 'upgrade', name];
    try {
      if (market) {
        if (!/^[\w][\w.-]*@[\w][\w.-]*$/.test(name)) return { ...row, detail: 'Unsupported marketplace identifier.' };
        args.push('--scope', scope);
        const preview = await run([...args, '--dry-run']);
        const match = /^\[dry-run\] Would (upgrade|downgrade|reinstall) (\S+) \((user|project)\): (\S+) -> (\S+)$/m.exec(preview);
        if (!match || match[2] !== name || match[3] !== scope || match[4] !== current) return { ...row, detail: 'No matching version preview in the marketplace catalog.' };
        row.latest = match[5];
        if (match[1] !== 'upgrade') return { ...row, status: 'current' };
      } else {
        if (!/^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/.test(name) || !semver.test(current) || !(await registryInstall(entry.path, name)))
          return { ...row, detail: 'Check linked, git or nonstandard plugins at their source.' };
        // omp resolves a bare name to a marketplace plugin first, even with --scope user.
        if (marketplace.some(other => other?.id?.startsWith(`${name}@`))) return { ...row, detail: 'A marketplace plugin uses this name. Update the npm plugin separately.' };
        row.latest = await latest(name);
        if (!newer(row.latest, current)) return { ...row, status: 'current' };
        args.push('--json');
      }
      identify(row, omp, cwd, entry.path);
      if (!ids?.includes(row.id)) return { ...row, status: 'available' };
      const result = await run(args);
      if (market) {
        if (!result.split(/\r?\n/).includes(`Upgraded ${name} (${scope}) to ${row.latest}`)) throw new Error('Unexpected upgrade result');
      } else {
        const { upgraded, to, changed } = JSON.parse(result);
        if (upgraded !== name || to !== row.latest || changed !== true) throw new Error('Unexpected upgrade result');
      }
      return { ...row, status: 'updated', current: row.latest };
    } catch {
      return { ...row, status: 'error', detail: row.latest ? 'Could not confirm the plugin update. Check again.' : 'Could not check this plugin.' };
    }
  }
}

let busy = false;

export function requireIdleTools() {
  if (busy) throw new Error('A tool update is already in progress.');
}

export async function toolUpdates(omp: string, cwd: string, files: McpFiles, ids: string[] | null, changed: () => void, run = command(omp, cwd), latest = latestNpm): Promise<ToolUpdate[]> {
  if (ids !== null && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) throw new Error('Invalid tool selection');
  requireIdleTools();
  busy = true;
  try {
    const [servers, extensions] = await Promise.all([mcpUpdates(files, ids), plugins(omp, cwd, run, ids, latest)]);
    // Replace the executable only after its plugin commands have exited.
    const tools = await builtins(omp, run, ids);
    const rows = [tools, ...extensions, ...servers];
    if (rows.some(row => row.status === 'updated')) changed();
    return rows;
  } finally {
    busy = false;
  }
}
