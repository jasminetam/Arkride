import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import type { ServeState } from '../shared/live.ts';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

interface Served {
  root: string;
  server: Server;
  url: string;
}

function within(outer: string, inner: string) {
  const path = relative(outer, inner);
  return !path.startsWith('..') && !isAbsolute(path);
}

function fail(response: ServerResponse, status: number, headers: Record<string, string> = {}) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  response.end(`${status}`);
}

/** Read-only: the files under the root, links resolved and kept inside it, and nothing else. */
async function answer(root: string, request: IncomingMessage, response: ServerResponse) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(response, 405, { Allow: 'GET, HEAD' });
  const raw = (request.url ?? '/').split(/[?#]/)[0]!;
  let path: string;
  try {
    path = decodeURIComponent(raw);
  } catch {
    return fail(response, 400);
  }
  if (!path.startsWith('/') || path.includes('\0')) return fail(response, 400);
  const target = resolve(root, `.${path}`);
  if (!within(root, target)) return fail(response, 403);
  const realRoot = await realpath(root);
  let real = await realpath(target).catch(() => '');
  if (!real) return fail(response, 404);
  if (!within(realRoot, real)) return fail(response, 403);
  let info = await stat(real);
  if (info.isDirectory()) {
    // Relative addresses in its page start from the folder.
    if (!path.endsWith('/')) return fail(response, 301, { Location: `${raw}/` });
    real = await realpath(join(real, 'index.html')).catch(() => '');
    if (!real) return fail(response, 404);
    if (!within(realRoot, real)) return fail(response, 403);
    info = await stat(real);
  }
  if (!info.isFile()) return fail(response, 404);
  response.writeHead(200, {
    'Content-Type': TYPES[extname(real).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (request.method === 'HEAD') return response.end();
  createReadStream(real)
    .on('error', () => response.destroy())
    .pipe(response);
}

/** One server per session for the files of its chosen folder, on this computer only. */
export class StaticServers {
  #served = new Map<string, Served>();

  status(id: string): ServeState | null {
    const served = this.#served.get(id);
    return served ? { url: served.url, root: served.root } : null;
  }

  async start(id: string, root: string): Promise<ServeState> {
    const running = this.#served.get(id);
    if (running?.root === root) return this.status(id)!;
    if (running) await this.stop(id);
    const server = createServer((request, response) => {
      answer(root, request, response).catch(() => {
        if (!response.headersSent) fail(response, 500);
        else response.destroy();
      });
    });
    const { promise, resolve: listening, reject } = Promise.withResolvers<void>();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => listening());
    await promise;
    const served = { root, server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/` };
    // Started again while this one opened.
    if (this.#served.has(id)) {
      server.close();
      return this.status(id)!;
    }
    this.#served.set(id, served);
    return this.status(id)!;
  }

  /** Resolves once the port is closed. */
  async stop(id: string) {
    const served = this.#served.get(id);
    if (!served) return;
    this.#served.delete(id);
    const { promise, resolve: closed } = Promise.withResolvers<void>();
    served.server.close(() => closed());
    served.server.closeAllConnections();
    await promise;
  }

  /** Stops the server of a session, or all of them. */
  cleanup(id?: string) {
    for (const key of this.#served.keys()) {
      if (id === undefined || key === id) this.stop(key).catch(error => console.error('Could not stop the static server', error));
    }
  }
}
