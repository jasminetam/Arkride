import { createHash, randomUUID } from 'node:crypto';
import type { PetEvent } from '../shared/companion.ts';
import type { AgentEvent } from './wire.ts';

export type PetSignal =
  | 'delegation'
  | 'handoff'
  | 'complete'
  | 'conflict'
  | 'stop'
  | 'limit'
  | 'answered'
  | Extract<AgentEvent, { type: 'tool_execution_start' | 'tool_execution_end' | 'auto_compaction_end' | 'manual_compaction_end' }>;
type Source = { record: { id: string; projectId: string }; agents: readonly { meta: { id: string; status: string } }[] };
type Command = 'test' | 'commit' | 'release' | 'merge';
const LONG_MS = 30_000;
const MAX = 64;

// Only a direct invocation: the exit code of a pipeline or compound script says nothing about its first command.
function classify(command: string): Command | undefined {
  if (/[\n\r;&|`<>$()]/.test(command)) return;
  if (
    /^(?:npm (?:run )?(?:test|t)|(?:pnpm|yarn|bun) (?:run )?test|(?:npx |bunx |pnpm exec )?(?:vitest|jest|mocha|playwright test)|node --test|pytest|python3? -m pytest|(?:cargo|go|dotnet) test)(?:\s|$)/.test(
      command,
    ) &&
    !/(?:^|\s)--(?:help|version|listTests|collect-only|dry-run|passWithNoTests)\b|^vitest list\b/.test(command)
  )
    return 'test';
  if (/^git commit(?:\s|$)/.test(command) && !/\s(?:--(?:dry-run|help|short|porcelain|long)|-h)\b/.test(command)) return 'commit';
  if (/^(?:gh release create|npm publish|cargo publish)(?:\s|$)/.test(command) && !/\s(?:--(?:dry-run|help|draft)|-h)\b/.test(command)) return 'release';
  if (/^git (?:merge|rebase|cherry-pick|pull)(?:\s|$)/.test(command)) return 'merge';
}

interface Call {
  agent: string;
  name: string;
  command?: Command;
  suite?: string;
  timer?: NodeJS.Timeout;
}

function remember<T>(map: Map<string, T>, key: string, value: T) {
  if (!map.has(key) && map.size >= MAX) map.delete(map.keys().next().value!);
  map.set(key, value);
}

/** Live RPC only, never replayed transcripts. Retain neither command lines nor results. */
export class PetEvents {
  #recent: PetEvent[] = [];
  #calls = new Map<string, Call>();
  #limited = new Map<string, boolean>();
  #failed = new Map<string, boolean>();
  #refresh: () => void;

  constructor(refresh: () => void) {
    this.#refresh = refresh;
  }

  get recent() {
    return this.#recent;
  }

  clear() {
    for (const call of this.#calls.values()) clearTimeout(call.timer);
    this.#calls.clear();
    this.#limited.clear();
    this.#failed.clear();
    this.#recent = [];
  }

  #emit(source: Source, kind: PetEvent['kind']) {
    let workers = 0;
    for (const { meta } of source.agents) if (meta.id !== 'main' && (meta.status === 'running' || meta.status === 'waiting')) workers++;
    const event = { id: randomUUID(), kind, project: source.record.projectId, at: Date.now(), workers };
    this.#recent = [...this.#recent.slice(1 - MAX), event];
    this.#refresh();
  }

  observe(source: Source, id: string, signal: PetSignal) {
    const agent = `${source.record.id}\0${id}`;
    if (typeof signal === 'string') {
      if (signal === 'stop') {
        for (const [key, call] of this.#calls)
          if (call.agent === agent) {
            clearTimeout(call.timer);
            this.#calls.delete(key);
          }
        return;
      }
      if (signal === 'answered') {
        if (this.#limited.delete(agent)) this.#emit(source, 'recovery');
        return;
      }
      if (signal === 'limit') {
        if (this.#limited.has(agent)) return;
        remember(this.#limited, agent, true);
      }
      return this.#emit(source, signal);
    }
    if (signal.type === 'auto_compaction_end' || signal.type === 'manual_compaction_end') {
      if (!signal.aborted && !signal.skipped && (signal.result || signal.action === 'shake')) this.#emit(source, 'compact');
      return;
    }
    if (!('toolCallId' in signal)) return;
    const key = `${agent}\0${signal.toolCallId}`;
    const name = signal.toolName;
    if (signal.type === 'tool_execution_start') {
      if (this.#calls.has(key) || !['bash', 'eval', 'edit', 'ast_edit', 'write'].includes(name)) return;
      const call: Call = { agent, name };
      if (this.#calls.size >= MAX) clearTimeout(this.#calls.values().next().value!.timer);
      remember(this.#calls, key, call);
      if (name !== 'bash' && name !== 'eval') return;
      const command = (signal.args as { command?: unknown } | null)?.command;
      if (name === 'bash' && typeof command === 'string') {
        const line = command.trim();
        call.command = classify(line);
        if (call.command === 'test') {
          call.suite = `${agent}\0${createHash('sha256').update(line).digest('hex')}`;
          this.#emit(source, 'test');
        }
      }
      call.timer = setTimeout(() => {
        call.timer = undefined;
        this.#emit(source, 'long');
      }, LONG_MS);
      return;
    }
    const call = this.#calls.get(key);
    if (!call) return;
    this.#calls.delete(key);
    clearTimeout(call.timer);
    const { result, isError } = signal;
    if (call.name !== name || (!result && !isError) || result?.noop || result?.useless) return;
    const { exitCode, wallTimeMs } = result?.details ?? {};
    if (call.timer && (wallTimeMs ?? 0) >= LONG_MS) this.#emit(source, 'long');
    const failed = isError || (exitCode !== undefined && exitCode !== 0);
    if (call.command === 'merge') {
      if (failed && result?.content?.some(block => block.type === 'text' && /^CONFLICT \([^)]+\):/m.test(block.text ?? ''))) this.#emit(source, 'conflict');
    } else if (call.suite) {
      if (failed) {
        remember(this.#failed, call.suite, false);
        this.#emit(source, 'fail');
      } else if (exitCode === 0) {
        this.#emit(source, 'pass');
        const edited = this.#failed.get(call.suite);
        if (this.#failed.delete(call.suite)) this.#emit(source, edited ? 'bug' : 'recovery');
      }
    } else if (call.command && exitCode === 0 && !failed) this.#emit(source, call.command);
    else if (!failed && (name === 'edit' || name === 'ast_edit' || name === 'write')) {
      for (const suite of this.#failed.keys()) if (suite.startsWith(`${agent}\0`)) this.#failed.set(suite, true);
    }
  }
}
