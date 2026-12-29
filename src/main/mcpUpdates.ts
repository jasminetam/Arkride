import { createHash } from 'node:crypto';
import type { McpScope, ToolUpdate } from '../shared/types.ts';
import { mcpLaunches, updateMcpArg, type McpFiles, type McpLaunch } from './mcp.ts';

const npmName = /^((?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*)(?:@(.+))?$/;
const pythonName = /^([a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)(?:\[[a-z0-9._,-]+\])?(?:(?:==|@)(.+))?$/i;
export const semver = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/;
const release = /^\d+(?:\.\d+)*$/;

// Only inspect the launcher's package slot, never flags or operands belonging to the server.
function packagePin({ command, args, remote, customRegistry }: McpLaunch) {
  if (remote) return 'Remote servers are updated by their host.';
  if (customRegistry) return 'Check this server with its configured package registry.';
  const npm = command === 'npx' || command === 'npx.cmd';
  if (!npm && command !== 'uvx' && command !== 'uvx.exe') return 'Update this command with its installer.';
  if (!Array.isArray(args) || !args.every(arg => typeof arg === 'string')) return 'Check the server launch arguments.';
  let index = npm && (args[0] === '-y' || args[0] === '--yes') ? 1 : 0;
  const source = npm ? '--package' : '--from';
  if (args[index] === source || (npm && args[index] === '-p')) index++;
  const arg = args[index] ?? '';
  const spec = arg.startsWith(`${source}=`) ? arg.slice(source.length + 1) : arg;
  const match = spec.length <= 256 && (npm ? npmName : pythonName).exec(spec);
  if (!match) return 'Check this package source or launcher options manually.';
  const [, name, current] = match;
  const stable = npm ? semver : release;
  if (!current || !stable.test(current)) return 'No exact stable version is pinned. The launcher resolves the version at startup.';
  return { npm, name, index, current, prefix: arg.slice(0, -current.length) };
}

async function registryVersion(url: string, npm: boolean): Promise<string> {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Registry unavailable');
  const data = (await response.json()) as { version?: unknown; info?: { version?: unknown; yanked?: boolean } };
  const latest = npm ? data.version : !data.info?.yanked && data.info?.version;
  if (typeof latest !== 'string' || latest.length > 128 || !(npm ? semver : release).test(latest)) throw new Error('No stable version');
  return latest;
}

export async function latestNpm(name: string): Promise<string> {
  if (name.length > 214 || npmName.exec(name)?.[1] !== name) throw new Error('Invalid npm package name');
  return registryVersion(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, true);
}

export function newer(latest: string, current: string) {
  const left = latest.split('.');
  const right = current.split('.');
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = BigInt(left[i] ?? 0) - BigInt(right[i] ?? 0);
    if (difference) return difference > 0;
  }
  return false;
}

export async function mcpUpdates(files: McpFiles, ids: string[] | null): Promise<ToolUpdate[]> {
  const requests = new Map<string, Promise<string>>();
  const results: Promise<ToolUpdate>[] = [];
  for (const scope of ['user', 'project'] as const) {
    const file = files[scope];
    if (!file) continue;
    let servers;
    try {
      servers = mcpLaunches(file);
    } catch {
      results.push(Promise.resolve({ id: `mcp:${scope}:read`, kind: 'mcp', scope, name: 'mcp.json', status: 'error', detail: 'Could not read this MCP configuration.' }));
      continue;
    }
    for (const { name, launch } of servers) results.push(check(file, scope, name, launch));
  }
  return Promise.all(results);

  async function check(file: string, scope: McpScope, name: string, launch: McpLaunch): Promise<ToolUpdate> {
    const key = createHash('sha256')
      .update(JSON.stringify([file, scope, name, launch]))
      .digest('hex');
    const row: ToolUpdate = { id: `mcp:${key}`, kind: 'mcp', scope, name, status: 'manual' };
    const pin = packagePin(launch);
    if (typeof pin === 'string') return { ...row, detail: pin };
    const { current, index } = pin;
    row.current = current;
    let latest: string;
    try {
      const source = `${pin.npm ? 'npm' : 'pypi'}:${pin.name}`;
      let request = requests.get(source);
      if (!request) {
        request = pin.npm ? latestNpm(pin.name) : registryVersion(`https://pypi.org/pypi/${pin.name}/json`, false);
        requests.set(source, request);
      }
      latest = await request;
    } catch {
      return { ...row, status: 'error', detail: `Could not check ${pin.name} on ${pin.npm ? 'npm' : 'PyPI'}.` };
    }
    row.latest = latest;
    row.detail = pin.name;
    if (!newer(latest, current)) return { ...row, status: 'current' };
    row.id += `:${latest}`;
    if (!ids?.includes(row.id)) return { ...row, status: 'available' };
    const value = pin.prefix + latest;
    try {
      if (!updateMcpArg(file, name, launch, index, value)) return { ...row, status: 'error', detail: 'The launch command changed. Check again.' };
      return { ...row, status: 'updated', current: latest };
    } catch {
      return { ...row, status: 'error', detail: 'Could not save this MCP configuration.' };
    }
  }
}
