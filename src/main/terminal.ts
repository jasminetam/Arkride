import { spawn, type ChildProcess } from 'node:child_process';
import { stripVTControlCharacters } from 'node:util';
import { LIVE_LOG_LIMIT, type TerminalEvent, type TerminalState } from '../shared/live.ts';
import { killTree } from './workspaceTools.ts';

const WINDOWS = process.platform === 'win32';
const MAX_INPUT = 4096;

interface Terminal {
  cwd: string;
  log: string;
  child?: ChildProcess;
  exit?: string;
}

/**
 * PowerShell reads its commands from stdin with the system's legacy code page, which turns some UTF-8 text into quotes, and
 * waits for more lines after an incomplete one, swallowing everything after it. Each line therefore arrives as ASCII
 * and runs on its own, still in the shell's own scope so that `cd` and variables last.
 */
function powershellLine(line: string) {
  return `Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(line).toString('base64')}')))\r\n`;
}

/** One persistent shell per session, in its working folder, without a console: commands go in line by line. */
export class Terminals {
  #terminals = new Map<string, Terminal>();
  #emit: (event: TerminalEvent) => void;

  constructor(emit: (event: TerminalEvent) => void) {
    this.#emit = emit;
  }

  #state(id: string, { cwd, log, child, exit }: Terminal): TerminalState {
    return { id, running: !!child, cwd, log, ...(exit !== undefined && { exit }) };
  }

  #append(id: string, terminal: Terminal, data: string) {
    terminal.log = (terminal.log + data).slice(-LIVE_LOG_LIMIT);
    this.#emit({ id, data });
  }

  #ended(id: string, terminal: Terminal, exit: string) {
    terminal.child = undefined;
    terminal.exit = exit;
    this.#emit({ id, exit });
  }

  status(id: string) {
    const terminal = this.#terminals.get(id);
    return terminal ? this.#state(id, terminal) : null;
  }

  cwdOf(id: string) {
    return this.#terminals.get(id)?.cwd;
  }

  start(id: string, cwd: string) {
    let terminal = this.#terminals.get(id);
    if (terminal?.child && terminal.cwd === cwd) return this.#state(id, terminal);
    if (terminal?.cwd !== cwd) {
      if (terminal) this.stop(id);
      terminal = { cwd, log: '' };
      this.#terminals.set(id, terminal);
    }
    const env = { ...process.env, BROWSER: 'none', TERM: 'dumb', NO_COLOR: '1', FORCE_COLOR: '0' };
    const child = WINDOWS
      ? spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', '-'], { cwd, env, windowsHide: true })
      : spawn(process.env.SHELL || '/bin/sh', [], { cwd, env, windowsHide: true, detached: true });
    const current = terminal;
    current.child = child;
    current.exit = undefined;
    const output = (data: string) => {
      if (current.child === child) this.#append(id, current, stripVTControlCharacters(data).replaceAll('\r\n', '\n'));
    };
    child.stdout.setEncoding('utf8').on('data', output);
    child.stderr.setEncoding('utf8').on('data', output);
    // A write after the shell is gone; its exit says so.
    child.stdin.on('error', () => {});
    child.on('error', error => {
      if (current.child === child) this.#ended(id, current, error.message);
    });
    child.on('exit', (code, signal) => {
      if (current.child === child) this.#ended(id, current, `Exited (${signal ?? code})`);
    });
    if (WINDOWS) child.stdin.write("[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); $ProgressPreference = 'SilentlyContinue'\r\n");
    return this.#state(id, current);
  }

  input(id: string, line: string) {
    const terminal = this.#terminals.get(id);
    if (!terminal?.child) throw new Error('Start the terminal first.');
    if (typeof line !== 'string' || !line.trim()) throw new Error('Enter a command.');
    if (line.length > MAX_INPUT) throw new Error(`A command can be at most ${MAX_INPUT} characters.`);
    if (/[\0\r\n]/.test(line)) throw new Error('Enter one line at a time.');
    this.#append(id, terminal, `> ${line}\n`);
    terminal.child.stdin!.write(WINDOWS ? powershellLine(line) : `${line}\n`);
  }

  stop(id: string) {
    const terminal = this.#terminals.get(id);
    if (!terminal) return null;
    const child = terminal.child;
    if (child?.pid) killTree(child.pid, () => child.exitCode === null && child.signalCode === null, 'Cannot stop the terminal.');
    if (child) this.#ended(id, terminal, 'Stopped');
    return this.#state(id, terminal);
  }

  clear(id: string) {
    const terminal = this.#terminals.get(id);
    if (terminal) terminal.log = '';
  }

  /** Stops and forgets the terminal of a session, or all of them. */
  cleanup(id?: string) {
    for (const key of this.#terminals.keys()) {
      if (id !== undefined && key !== id) continue;
      try {
        this.stop(key);
        this.#terminals.delete(key);
      } catch (error) {
        console.error('Could not stop terminal', error);
      }
    }
  }
}
