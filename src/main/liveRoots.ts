import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative as relativePath, sep } from 'node:path';
import type { LiveRoot, LiveRoots } from '../shared/live.ts';

const MAX_DEPTH = 3;
const MAX_FOLDERS = 2000;
const MAX_ROOTS = 30;
const MAX_COMMANDS = 4;
const SKIPPED = new Set(['node_modules', '__pycache__', 'venv', 'dist', 'build', 'out', 'coverage', 'target', 'bin', 'obj']);
const MARKERS = [
  'package.json',
  'index.html',
  'vite.config.js',
  'vite.config.ts',
  'vite.config.mjs',
  'vite.config.mts',
  'server.js',
  'server.mjs',
  'server.cjs',
  'manage.py',
  'app.py',
  'main.py',
  'pyproject.toml',
  'requirements.txt',
  'Cargo.toml',
  'go.mod',
  'Gemfile',
  'composer.json',
];
const SCRIPTS: [string, string][] = [
  ['dev', 'npm run dev'],
  ['start', 'npm start'],
  ['serve', 'npm run serve'],
  ['preview', 'npm run preview'],
];

interface Folder {
  path: string;
  relative: string;
  files: string[];
  folders: string[];
  /** Has node_modules, which the scan skips. */
  installed: boolean;
}

async function readFolder(path: string, relative: string): Promise<Folder> {
  const entries = await readdir(path, { withFileTypes: true });
  return {
    path,
    relative,
    // Links and junctions are neither: they may lead out of the base.
    files: entries.flatMap(entry => (entry.isFile() ? entry.name : [])),
    folders: entries.flatMap(entry => (entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED.has(entry.name.toLowerCase()) ? entry.name : [])),
    installed: entries.some(entry => entry.name === 'node_modules'),
  };
}

async function packageScripts(path: string) {
  try {
    const json: unknown = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
    if (!json || typeof json !== 'object') return { scripts: {}, dependencies: false };
    const { scripts, dependencies, devDependencies } = json as Record<string, unknown>;
    const filled = (value: unknown) => !!value && typeof value === 'object' && Object.keys(value).length > 0;
    return { scripts: scripts && typeof scripts === 'object' ? (scripts as Record<string, unknown>) : {}, dependencies: filled(dependencies) || filled(devDependencies) };
  } catch {
    // Unreadable or not JSON: nothing to suggest from it.
    return { scripts: {}, dependencies: false };
  }
}

/** Start commands for a folder with these marker files, best first. */
async function commandsFor({ path, installed }: Folder, kinds: string[]) {
  const commands: string[] = [];
  let script = false;
  if (kinds.includes('package.json')) {
    const { scripts, dependencies } = await packageScripts(path);
    if (dependencies && !installed) commands.push('npm install');
    for (const [name, command] of SCRIPTS) if (typeof scripts[name] === 'string') commands.push(command);
    script = typeof scripts.start === 'string' || typeof scripts.dev === 'string';
  }
  const server = kinds.find(kind => kind.startsWith('server.'));
  if (server && !script) commands.push(`node ${server}`);
  if (kinds.includes('manage.py')) commands.push('python manage.py runserver 127.0.0.1:8000');
  return commands.slice(0, MAX_COMMANDS);
}

const markersIn = (folder: Folder) => MARKERS.filter(marker => folder.files.includes(marker));

async function describe(folder: Folder): Promise<LiveRoot> {
  const kinds = markersIn(folder);
  const times = await Promise.all(
    folder.files.map(file =>
      stat(join(folder.path, file)).then(
        ({ mtimeMs }) => mtimeMs,
        () => 0,
      ),
    ),
  );
  return {
    path: folder.path,
    relative: folder.relative,
    kinds,
    modified: Math.max(0, ...times),
    commands: await commandsFor(folder, kinds),
    static: kinds.includes('index.html'),
    nested: false,
  };
}

/** Whether `inner` is `outer` or inside it. */
function within(outer: string, inner: string) {
  const path = relativePath(outer, inner);
  return !path.startsWith('..') && !isAbsolute(path);
}

/** The absolute folder of a root, after checking that it is a folder inside the base, links resolved. */
export async function rootFolder(base: string, relative: string) {
  if (typeof relative !== 'string' || /[\0\\]/.test(relative) || (relative && relative.split('/').some(part => !part || part === '.' || part === '..'))) {
    throw new Error('Unknown folder');
  }
  const path = relative ? join(base, ...relative.split('/')) : base;
  const [real, realBase] = await Promise.all([realpath(path).catch(() => ''), realpath(base)]);
  if (!real || !within(realBase, real) || !(await stat(real)).isDirectory()) throw new Error(`${relative || base} is not a folder inside ${base}.`);
  return path;
}

/** The relative path of a folder chosen on disk, which must be inside the base. */
export async function pickedRoot(base: string, picked: string) {
  const [real, realBase] = await Promise.all([realpath(picked).catch(() => ''), realpath(base)]);
  if (!real || !within(realBase, real)) throw new Error(`Choose a folder inside ${base}.`);
  return relativePath(realBase, real).split(sep).join('/');
}

/** The folders under the base that look like apps, breadth first; the base comes first even without markers. */
export async function scanRoots(base: string, extra?: string): Promise<LiveRoot[]> {
  const found: LiveRoot[] = [];
  let queue = [{ path: base, relative: '' }];
  let visited = 0;
  for (let depth = 0; depth <= MAX_DEPTH && queue.length; depth++) {
    const next: typeof queue = [];
    for (const { path, relative } of queue) {
      if (visited++ >= MAX_FOLDERS) break;
      // Unreadable folders below the base are left out.
      const folder = await readFolder(path, relative).catch((error: Error) => {
        if (!relative) throw error;
      });
      if (!folder) continue;
      if (!relative || relative === extra || markersIn(folder).length) found.push(await describe(folder));
      for (const name of folder.folders) next.push({ path: join(path, name), relative: relative ? `${relative}/${name}` : name });
    }
    queue = next;
  }
  if (extra && !found.some(root => root.relative === extra)) {
    const path = await rootFolder(base, extra).catch(() => '');
    if (path) found.push(await describe(await readFolder(path, extra)));
  }
  const [first, ...rest] = found;
  for (const root of rest) root.nested = rest.some(other => other !== root && root.relative.startsWith(`${other.relative}/`));
  const newest = (a: LiveRoot, b: LiveRoot) => b.modified - a.modified || a.relative.localeCompare(b.relative);
  return [first!, ...rest.filter(root => !root.nested).sort(newest), ...rest.filter(root => root.nested).sort(newest)].slice(0, MAX_ROOTS);
}

/** The saved choice while it is listed; else the base when it has a marker; else the newest root that is not nested. */
export function chooseRoot(roots: LiveRoot[], saved?: string) {
  if (saved !== undefined && roots.some(root => root.relative === saved)) return saved;
  const [base, ...rest] = roots;
  if (base?.kinds.length) return '';
  return rest.find(root => !root.nested)?.relative ?? '';
}

export async function listRoots(base: string, saved?: string): Promise<LiveRoots> {
  const roots = await scanRoots(base, saved);
  return { base, roots, selected: chooseRoot(roots, saved) };
}

/** The folder of the chosen root, without a scan when a saved one is still there. */
export async function selectedRoot(base: string, saved?: string) {
  if (saved !== undefined) {
    const path = await rootFolder(base, saved).catch(() => undefined);
    if (path) return path;
  }
  const { roots, selected } = await listRoots(base);
  return roots.find(root => root.relative === selected)!.path;
}
