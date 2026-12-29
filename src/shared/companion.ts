import type { BrowserPreview } from './browserPreview.ts';
import { suggestionsPrompt } from './suggestions.ts';
import type { AgentMeta, Item, OpenItem, ProgressReport, TodoPhase, UiRequest } from './types.ts';

export type CompanionMood = 'idle' | 'running' | 'waiting' | 'completed' | 'failed';
export type CompanionActivity = 'thinking' | 'writing' | 'reading' | 'editing' | 'command' | 'searching' | 'browsing' | 'delegating';

interface CompanionSummary {
  mood: CompanionMood;
  /** Only while mood is 'running'. */
  activity?: CompanionActivity;
  /** Session title or worker id; '' when idle. */
  title: string;
  /** One short line of what is happening; '' when idle. */
  detail: string;
  /** Workers of that session at work now. */
  workers: number;
  /** 0-100, absent while unknown. */
  progress?: number;
}

export interface CompanionRow extends CompanionSummary {
  id: string;
  workerDetails: string[];
  verify: string[];
  todos: string[];
  savedTodos?: string[];
  advice?: { id: string; title?: string; message?: string; options?: string[] };
  suggestions: string[];
  canSendSuggestions?: boolean;
  report?: string;
}

export interface CompanionProgress extends CompanionSummary {
  sessionId: string;
  workerId?: string;
}

export interface PetEvent {
  id: string;
  kind: 'test' | 'pass' | 'fail' | 'bug' | 'compact' | 'limit' | 'commit' | 'release' | 'conflict' | 'recovery' | 'delegation' | 'handoff' | 'complete' | 'long';
  project: string;
  at: number;
  workers: number;
}

export type CompanionDock = 'pocket' | 'window' | 'free';
export type CompanionSessionSize = 'small' | 'medium' | 'large';

export interface CompanionDraft {
  text: string;
  files: { name: string; path: string }[];
  sessionId?: string;
}

export interface CompanionState extends CompanionSummary {
  /** Oldest first; independent of whether the corresponding session is still visible. */
  petEvents?: PetEvent[];
  project?: string;
  awaySince?: number;
  /** Further sessions at work or waiting. */
  others: number;
  /** Primary session first, followed by other active sessions and unseen finishes. */
  sessions?: CompanionRow[];
  /** Up to two more live summaries, nearest the primary first. */
  companions?: CompanionProgress[];
}

export interface CompanionBridge {
  onPreview(listener: (tabId: number, preview: BrowserPreview | null) => void): void;
  onState(listener: (state: CompanionState) => void): void;
  /** Call once the listener is set; main answers with the current state. */
  ready(): void;
  /** Bring Arkride forward on the chosen session, by default the primary one. */
  open(sessionId?: string): void;
  draft(text: string, files: File[], sessionId?: string): Promise<void>;
  dock(mode: CompanionDock): void;
  /** Null restores the pet and its live cards. */
  sessionSize(size: CompanionSessionSize | null): void;
  /** Let the other four pets explore this display. Null calls them home. */
  roam(favourite: string | null): void;
  saveTodo(sessionId: string, text: string): Promise<void>;
  advise(sessionId: string, requestId: string, value: string): Promise<void>;
  sendSuggestions(sessionId: string, suggestions: string[]): Promise<void>;
  editing(active: boolean): void;
  /** Turn off the companion setting. */
  hide(): void;
  /** Move the window by this many screen pixels. */
  move(dx: number, dy: number): void;
  /** true while the pointer is over something drawn; elsewhere clicks pass through the window. */
  hover(over: boolean): void;
}

/** Width and height of the pet's anchor square. */
export const COMPANION_SIZE = 260;

/** Largest uniform scale that fits all tiles, preferring a stack beside the pet on ties. */
export function previewGrid(width: number, height: number, count: number) {
  let columns = 0;
  let rows = 0;
  let scale = 0;
  for (let across = 1; across <= count; across++) {
    const horizontal = Math.min(1, width / (248 * across - 8));
    if (horizontal <= scale) break;
    const down = Math.ceil(count / across);
    const fit = Math.min(horizontal, height / (166 * down - 8));
    if (fit > scale) {
      columns = across;
      rows = down;
      scale = fit;
    }
  }
  return { columns, rows, scale, width: Math.min(width, Math.ceil((248 * columns - 8) * scale)), height: Math.min(height, Math.ceil((166 * rows - 8) * scale)) };
}

/** A live session, as far as the companion needs it. */
export interface CompanionSession {
  project?: string;
  id: string;
  title: string;
  updatedAt: number;
  needsInput: boolean;
  busy: boolean;
  agents: readonly { meta: AgentMeta; items: readonly Item[] }[];
  todos?: readonly TodoPhase[];
  requests?: readonly UiRequest[];
  reports?: readonly ProgressReport[];
  openItems?: readonly OpenItem[];
  suggestions?: readonly string[];
}

type LiveItem = Extract<Item, { kind: 'tool' | 'text' | 'thinking' }>;

const TOOLS: Record<string, CompanionActivity> = {
  read: 'reading',
  grep: 'searching',
  glob: 'searching',
  web_search: 'searching',
  write: 'editing',
  edit: 'editing',
  ast_edit: 'editing',
  bash: 'command',
  eval: 'command',
  browser: 'browsing',
  browser_tab: 'browsing',
  task: 'delegating',
  wait: 'delegating',
};

const LABELS: Record<CompanionActivity, string> = {
  thinking: 'Thinking',
  writing: 'Writing',
  reading: 'Reading files',
  editing: 'Editing files',
  command: 'Running a command',
  searching: 'Searching',
  browsing: 'Browsing',
  delegating: 'Waiting for workers',
};

const DETAIL_MAX = 80;
/** What is live belongs to the running turn, at the end of the transcript. */
const LIVE_SCAN = 50;

function liveItem(items: readonly Item[]): LiveItem | undefined {
  for (let i = items.length - 1; i >= 0 && i >= items.length - LIVE_SCAN; i--) {
    const item = items[i]!;
    if (item.kind === 'tool') {
      if (item.status === 'running') return item;
    } else if ((item.kind === 'text' || item.kind === 'thinking') && item.live) return item;
  }
}

function activityOf(item: LiveItem | undefined, workers: number): CompanionActivity {
  if (item?.kind === 'text') return 'writing';
  if (item?.kind !== 'tool') return 'thinking';
  const activity = TOOLS[item.name] ?? 'thinking';
  return activity === 'delegating' && !workers ? 'thinking' : activity;
}

function progressOf({ progressPercent }: AgentMeta) {
  if (progressPercent !== undefined && Number.isFinite(progressPercent)) return Math.min(100, Math.max(0, Math.round(progressPercent)));
}

function concise(text: string) {
  const line = text.trim().replace(/\s+/g, ' ');
  return line.length > DETAIL_MAX ? `${line.slice(0, DETAIL_MAX - 1)}…` : line;
}

function requestLabel(request: UiRequest) {
  if (request.secret) return 'Secret input needed';
  if (request.approval) return 'Approval needed';
  if (request.method === 'confirm') return 'Confirmation needed';
  return 'Needs your answer';
}

function adviceFor(requests: readonly UiRequest[]): CompanionRow['advice'] {
  for (const request of requests) {
    const { id, method, title, message, options, secret, approval } = request;
    if (secret || approval || typeof id !== 'string' || !id || (method !== 'input' && method !== 'select')) continue;
    // Session.answer resolves by id alone.
    if (requests.some(other => other !== request && other.id === id)) continue;
    if (method === 'input') return { id, title, message };
    if (Array.isArray(options) && options.length && options.every(option => typeof option === 'string' && option.trim())) {
      return { id, title, message, options: options.slice() };
    }
  }
}

/** Check the question the user saw against the live one, even between coalesced updates. */
export function companionAnswer(shown: CompanionRow, current: CompanionRow, requestId: unknown, value: unknown) {
  const before = shown.advice;
  const now = current.advice;
  if (
    !before ||
    !now ||
    shown.id !== current.id ||
    before.id !== requestId ||
    now.id !== requestId ||
    before.title !== now.title ||
    before.message !== now.message ||
    before.options?.length !== now.options?.length ||
    before.options?.some((option, index) => option !== now.options?.[index])
  ) {
    throw new Error('The question changed. Review it again.');
  }
  if (typeof value !== 'string' || !value.trim() || (now.options && !now.options.includes(value))) throw new Error('Enter a valid answer.');
  return value;
}

/** The renderer can identify the list it saw, but only the live session supplies the prompt. */
export function companionSuggestionsPrompt(shown: CompanionRow, current: CompanionRow, ideas: unknown) {
  const { suggestions } = current;
  if (
    !shown.canSendSuggestions ||
    !current.canSendSuggestions ||
    shown.id !== current.id ||
    !Array.isArray(ideas) ||
    ideas.length !== suggestions.length ||
    shown.suggestions.length !== suggestions.length ||
    suggestions.some((idea, index) => idea !== shown.suggestions[index] || idea !== ideas[index])
  ) {
    throw new Error('Suggestions no longer available. Review the session again.');
  }
  return suggestionsPrompt(suggestions);
}

const TODO_LABELS = { pending: 'Pending', in_progress: 'In progress', completed: 'Done', abandoned: 'Abandoned' };

function describe(session: CompanionSession, mood: Exclude<CompanionMood, 'idle'>, companions: CompanionProgress[], workerLimit: number): CompanionRow {
  const main = session.agents.find(agent => agent.meta.id === 'main');
  let latestWorker: AgentMeta | undefined;
  let workerItem: LiveItem | undefined;
  const workerDetails: string[] = [];
  for (const { meta, items } of session.agents) {
    if (meta.id === 'main' || (meta.status !== 'running' && meta.status !== 'waiting')) continue;
    const item = meta.status === 'running' ? liveItem(items) : undefined;
    const activity = meta.status === 'running' ? activityOf(item, 0) : undefined;
    const detail = activity ? (item?.kind === 'tool' && item.intent) || LABELS[activity] : 'Waiting';
    workerDetails.push(concise(`${meta.id}: ${detail}`));
    if (mood !== 'running') continue;
    if (companions.length < workerLimit) {
      companions.push({ sessionId: session.id, workerId: meta.id, title: meta.id, mood: meta.status, activity, detail: concise(detail), workers: 0, progress: progressOf(meta) });
    }
    if (main?.meta.status !== 'running' && meta.status === 'running' && (!latestWorker || (meta.startedAt ?? 0) > (latestWorker.startedAt ?? 0))) {
      latestWorker = meta;
      workerItem = item;
    }
  }
  const verify: string[] = session.requests?.map(requestLabel) ?? [];
  const question = verify[0];
  let savedTodos: string[] | undefined;
  for (const item of session.openItems ?? []) {
    if (item.deferred) (savedTodos ??= []).push(item.text);
    else if (item.kind === 'unverified') verify.push(item.text);
  }
  const todos: string[] = [];
  for (const phase of session.todos ?? []) for (const task of phase.tasks) todos.push(`${TODO_LABELS[task.status]}: ${task.content}`);
  const workers = workerDetails.length;
  const state: CompanionRow = { id: session.id, mood, title: session.title || 'New session', detail: '', workers, workerDetails, verify, todos, suggestions: session.suggestions?.slice() ?? [] };
  if ((mood === 'completed' || mood === 'failed') && !session.requests?.length && state.suggestions.length > 1) state.canSendSuggestions = true;
  if (savedTodos) state.savedTodos = savedTodos;
  if (mood === 'waiting' && session.requests) {
    const advice = adviceFor(session.requests);
    if (advice) state.advice = advice;
  }
  const startedAt = main?.meta.startedAt;
  const report = session.reports?.findLast(entry => entry.startedAt === startedAt);
  if (report) state.report = report.text;
  if (mood === 'completed') state.detail = 'Done';
  else if (mood === 'failed') state.detail = 'Stopped with an error';
  else {
    const progress = main && (main.meta.status === 'running' || main.meta.status === 'waiting') ? progressOf(main.meta) : undefined;
    if (progress !== undefined) state.progress = progress;
    if (mood === 'waiting') state.detail = question ?? 'Needs your answer';
    else if (main) {
      const actor = latestWorker ?? main.meta;
      const item = latestWorker ? workerItem : actor.status === 'running' ? liveItem(main.items) : undefined;
      const activity = activityOf(item, workers);
      // `meta.activity` is a sentence, or a bare tool name, which says less than the label.
      const own = activity === 'thinking' && actor.status === 'running' && /^[A-Z]/.test(actor.activity) ? actor.activity : LABELS[activity];
      const detail = (item?.kind === 'tool' && item.intent) || own;
      state.activity = activity;
      state.detail = concise(detail);
    }
  }
  return state;
}

function sessionProgress({ id, mood, title, detail, workers, activity, progress }: CompanionRow): CompanionProgress {
  return { sessionId: id, mood, title, detail, workers, activity, progress };
}

/** Finished after the user last looked. A run the user stopped is not news. */
function unseen(session: CompanionSession, seenAt: number) {
  const status = session.agents.find(agent => agent.meta.id === 'main')?.meta.status;
  if (status !== 'completed' && status !== 'failed') return;
  return session.agents.some(({ meta }) => (meta.endedAt ?? 0) > seenAt) ? status : undefined;
}

/**
 * What the companion shows: a session waiting for the user, else one at work, else one that finished since `seenAt`;
 * among several of a kind the latest. `sessionId` is the one shown.
 */
export function companionState(sessions: Iterable<CompanionSession>, seenAt: number): { state: CompanionState; sessionId?: string } {
  const visible: { session: CompanionSession; mood: Exclude<CompanionMood, 'idle'>; rank: number }[] = [];
  let active = 0;
  for (const session of sessions) {
    let mood: Exclude<CompanionMood, 'idle'> | undefined;
    let rank = 1;
    if (session.needsInput) [mood, rank] = ['waiting', 3];
    else if (session.busy) [mood, rank] = ['running', 2];
    else mood = unseen(session, seenAt);
    if (!mood) continue;
    if (rank > 1) active++;
    visible.push({ session, mood, rank });
  }
  if (!visible.length) return { state: { mood: 'idle', title: '', detail: '', workers: 0, others: 0 } };
  visible.sort((a, b) => b.rank - a.rank || b.session.updatedAt - a.session.updatedAt);
  const companions: CompanionProgress[] = [];
  const workerLimit = visible[0]!.mood !== 'running' ? 0 : active > 1 ? 1 : 2;
  const rows = visible.map(({ session, mood }) => describe(session, mood, companions, workerLimit));
  const { id, mood, title, detail, workers, activity, progress } = rows[0]!;
  const state: CompanionState = { mood, title, detail, workers, activity, progress, others: Math.max(0, active - 1), sessions: rows };
  if (mood === 'running' && (active > 1 || workers > 1)) {
    if (active > 1) companions.unshift(sessionProgress(rows[1]!));
    if (active > 2 && companions.length < 2) companions.push(sessionProgress(rows[2]!));
    state.companions = companions;
  }
  return { state, sessionId: id };
}

/** `position`, moved as little as needed for the whole window to be inside `area`. */
export function clampCompanion({ x, y }: { x: number; y: number }, area: { x: number; y: number; width: number; height: number }) {
  return {
    x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - COMPANION_SIZE))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + area.height - COMPANION_SIZE))),
  };
}
