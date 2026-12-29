import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const MAX_BYTES = 10 * 1024 * 1024;

export function imageExtension(src: unknown): string | undefined {
  if (typeof src !== 'string') return;
  for (const extension in TYPES) {
    const prefix = `data:${TYPES[extension]};base64,`;
    if (!src.startsWith(prefix)) continue;
    const length = src.length - prefix.length;
    const padding = src.endsWith('==') ? 2 : src.endsWith('=') ? 1 : 0;
    if (!length || length % 4 || (length / 4) * 3 - padding > MAX_BYTES) return;
    // Padded base64 has zero unused bits in the last digit.
    if (padding === 2 && !/[AQgw]==$/.test(src)) return;
    if (padding === 1 && !/[AEIMQUYcgkosw048]=$/.test(src)) return;
    const payload = /[A-Za-z0-9+/]+={0,2}$/y;
    payload.lastIndex = prefix.length;
    return payload.test(src) ? extension.slice(1) : undefined;
  }
}

/**
 * A picture a reply points at, as a data URL. It can be anywhere this computer reaches, network shares included;
 * the path comes from a model, so only image files are read, judged after links are resolved. Relative paths
 * start at `project`.
 */
export async function readImage(path: string, project: string) {
  const file = await realpath(resolve(project, path));
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) throw new Error('Only png, jpg, gif and webp pictures are shown');
  const info = await stat(file);
  if (!info.isFile() || info.size > MAX_BYTES) throw new Error('The picture is larger than 10 MB');
  return `data:${type};base64,${(await readFile(file)).toString('base64')}`;
}
