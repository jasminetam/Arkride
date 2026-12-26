/** Characters of terminal output kept in main. */
export const LIVE_LOG_LIMIT = 64000;

export interface TerminalState {
  id: string;
  running: boolean;
  cwd: string;
  log: string;
  exit?: string;
}

export type TerminalEvent = { id: string; data: string } | { id: string; exit: string };

/** A folder in the session's working folder that looks like an app. */
export interface LiveRoot {
  /** Absolute. */
  path: string;
  /** Relative to the base, with '/' separators; '' for the base itself. */
  relative: string;
  /** Marker files found, such as 'index.html' or 'server.js'. */
  kinds: string[];
  /** Newest modification time (ms) of the regular files directly in the folder, 0 if none. */
  modified: number;
  /** Suggested start commands, best first, at most 4. */
  commands: string[];
  /** Has an index.html. */
  static: boolean;
  /** Inside another listed root other than the base. */
  nested: boolean;
}

export interface LiveRoots {
  base: string;
  roots: LiveRoot[];
  /** The relative path of the chosen root. */
  selected: string;
}

export interface ServeState {
  url: string;
  /** Absolute. */
  root: string;
}

/** CSS pixels, from getBoundingClientRect. */
export interface LiveRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LiveViewState {
  url: string;
  title: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  error?: string;
  /** An address outside this computer that the page tried to open. */
  blocked?: string;
}

export type LiveViewAction = { type: 'show'; rect: LiveRect } | { type: 'hide' } | { type: 'navigate'; url: string } | { type: 'back' } | { type: 'forward' } | { type: 'reload' } | { type: 'stop' };

const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const MAX_FOUND = 5;

/** http/https, hostname 127.0.0.1, localhost or [::1], no username/password. */
export function isLoopbackUrl(url: string): boolean {
  if (typeof url !== 'string' || !URL.canParse(url)) return false;
  const { protocol, hostname, username, password } = new URL(url);
  return (protocol === 'http:' || protocol === 'https:') && LOOPBACK_HOSTS.includes(hostname) && !username && !password;
}

const count = (text: string, char: string) => text.split(char).length - 1;

/** Drops what ends a sentence around the address; a closing bracket stays when the address opened it. */
function trimEnd(url: string) {
  for (;;) {
    const last = url.at(-1) ?? '';
    const unopened = (last === ')' && count(url, ')') > count(url, '(')) || (last === ']' && count(url, ']') > count(url, '['));
    if (!unopened && !'.,;:!?'.includes(last)) return url;
    url = url.slice(0, -1);
  }
}

/** Unique loopback http(s) URLs found in text, in order of first appearance, trailing punctuation trimmed, at most 5. */
export function loopbackUrls(text: string): string[] {
  const found = new Set<string>();
  for (const [match] of text.matchAll(/https?:\/\/[^\s<>"'`]+/g)) {
    const url = trimEnd(match);
    if (!isLoopbackUrl(url)) continue;
    found.add(url);
    if (found.size === MAX_FOUND) break;
  }
  return [...found];
}
