import { BrowserWindow, ipcMain, type IpcMainEvent, type IpcMainInvokeEvent, MessageChannelMain, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { BrowserPreview } from '../shared/browserPreview.ts';
import {
  COMPANION_SIZE,
  companionAnswer,
  type CompanionDock,
  type CompanionRow,
  type CompanionSession,
  type CompanionSessionSize,
  type CompanionState,
  companionState,
  companionSuggestionsPrompt,
} from '../shared/companion.ts';
import { companionBounds, dockedCompanion, movedCompanion, sessionBounds } from './companionBounds.ts';
import { companionDraft } from './companionDraft.ts';
import { CompanionPreviews } from './companionPreviews.ts';
import { CompanionRoam } from './companionRoam.ts';
import { GUEST_SIZE, roamingPet, type RoamingPet } from './companionRoamRoute.ts';
import { PetEvents } from './petEvents.ts';

const PAGE = join(__dirname, '../renderer/companion.html');
/** Streaming changes the sessions many times a second; the companion is told at most this often. */
const COALESCE_MS = 150;

function workAreaFor(position: Point) {
  return screen.getDisplayMatching({ ...position, width: COMPANION_SIZE, height: COMPANION_SIZE }).workArea;
}

interface Point {
  x: number;
  y: number;
}

export interface CompanionHost {
  /** The setting is on and the main window exists. */
  enabled(): boolean;
  previews(enabled: boolean): void;
  mainWindow(): BrowserWindow | null;
  sessions(): CompanionSession[];
  saveTodo(sessionId: string, text: string): Promise<void> | undefined;
  advise(sessionId: string, requestId: string, value: string): void;
  prompt(sessionId: string, text: string): Promise<void>;
  /** The user is looking at the main window. */
  focused(): boolean;
  /** Brings Arkride forward, on the session if one is shown. */
  open(sessionId?: string): void;
  /** Turns the setting off. */
  hide(): void;
  position(): Point | undefined;
  savePosition(position: Point): void;
}

/** The floating creature's window, and the state it is fed. Nothing runs while there is no window. */
export class Companion {
  #host: CompanionHost;
  #window: BrowserWindow | null = null;
  #anchor!: Point;
  #dock: CompanionDock = 'free';
  #favourite: RoamingPet | null = null;
  #guests?: CompanionRoam;
  #awaySince?: number;
  events?: PetEvents;
  #cards = 0;
  #sessionSize: CompanionSessionSize | null = null;
  #timer: NodeJS.Timeout | undefined;
  #sent: CompanionState | undefined;
  #shown: string | undefined;
  /** Runs that ended before this have been seen. */
  #seenAt = 0;
  #suspended = false;
  #ready = false;
  #previewing = false;
  #previews = new CompanionPreviews();

  constructor(host: CompanionHost) {
    this.#host = host;
    this.#on('companion:ready', () => {
      this.#window!.setFocusable(false);
      this.#setSessionSize(null);
      this.#sent = undefined;
      this.#send();
      this.#ready = true;
      this.#syncPreviews();
    });
    this.#on('companion:open', id => {
      if (id !== undefined && (typeof id !== 'string' || !this.#sent?.sessions?.some(row => row.id === id))) return;
      this.#host.open(id ?? this.#shown);
      this.seen();
    });
    this.#on('companion:hide', () => this.#host.hide());
    this.#on('companion:roam', favourite => {
      if (favourite === null || roamingPet(favourite)) this.#roam(favourite);
    });
    this.#on('companion:dock', mode => {
      if (mode !== 'pocket' && mode !== 'window' && mode !== 'free') return;
      this.#dock = mode;
      if (mode !== 'free') this.#roam(null);
      this.#place();
    });
    this.#on('companion:sessionSize', size => {
      if (size === null || size === 'small' || size === 'medium' || size === 'large') this.#setSessionSize(size);
    });
    ipcMain.handle('companion:draft', async (event, text: unknown, paths: unknown, id: unknown) => {
      if (!this.#trusted(event)) throw new Error('Unknown sender');
      const draft = companionDraft(text, paths, id);
      if (id !== undefined && (!this.#sent?.sessions?.some(row => row.id === id) || !this.#host.sessions().some(session => session.id === id))) throw new Error('Session not available.');
      const owner = this.#host.mainWindow();
      if (!owner || owner.isDestroyed() || owner.webContents.isLoadingMainFrame()) throw new Error('Arkride is not ready.');
      // A private reply port keeps local paths off the browser bridge. Clear the pet input only on acceptance.
      const { port1, port2 } = new MessageChannelMain();
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const timer = setTimeout(() => resolve(false), 15000);
      try {
        port1.once('message', reply => resolve(reply.data === true));
        port1.start();
        owner.webContents.postMessage('companion:draft', draft, [port2]);
        if (!(await promise)) throw new Error('Open a project in Arkride and try again.');
      } finally {
        clearTimeout(timer);
        port1.close();
      }
      this.#host.open();
    });
    this.#handle('companion:saveTodo', (shown, _current, text) => {
      if (typeof text !== 'string') throw new Error('Enter a task.');
      return this.#host.saveTodo(shown.id, text);
    });
    this.#handle('companion:advise', (shown, current, requestId, value) => {
      const answer = companionAnswer(shown, current, requestId, value);
      this.#host.advise(shown.id, current.advice!.id, answer);
    });
    this.#handle('companion:sendSuggestions', (shown, current, ideas) => {
      // prompt marks the session running synchronously, so a second invocation sees it busy.
      return this.#host.prompt(current.id, companionSuggestionsPrompt(shown, current, ideas));
    });
    this.#on('companion:editing', active => {
      if (typeof active !== 'boolean') return;
      const window = this.#window!;
      window.setFocusable(active);
      if (active) window.focus();
    });
    this.#on('companion:move', (dx, dy) => {
      if (typeof dx === 'number' && typeof dy === 'number' && Number.isFinite(dx) && Number.isFinite(dy)) this.#move(dx, dy);
    });
    this.#on('companion:hover', over => {
      if (typeof over === 'boolean') this.#window!.setIgnoreMouseEvents(!over, { forward: true });
    });
    const settle = () => this.#window && this.#place();
    screen.on('display-added', settle);
    screen.on('display-removed', settle);
    screen.on('display-metrics-changed', settle);
  }

  /** Follows the setting. */
  apply() {
    if (!this.#host.enabled()) return this.destroy();
    if (!this.#window) this.#create();
  }

  destroy() {
    this.#ready = false;
    this.#syncPreviews();
    this.#roam(null);
    this.events?.clear();
    this.events = undefined;
    this.#dock = 'free';
    this.#awaySince = undefined;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#window?.destroy();
    this.#window = null;
  }

  preview(tabId: number, preview: BrowserPreview | null) {
    if (this.#previewing && this.#window) this.#previews.update(PAGE, this.#window, tabId, preview);
  }

  #syncPreviews() {
    const enabled = this.#ready && !this.#suspended && !!this.#window?.isVisible();
    if (enabled === this.#previewing) return;
    this.#previewing = enabled;
    if (!enabled) this.#previews.destroy();
    this.#host.previews(enabled);
  }

  follow() {
    if (this.#window && this.#dock === 'window') this.#place();
  }

  /** Call when a session may have changed. */
  refresh() {
    if (!this.#window) return;
    this.#timer ??= setTimeout(() => this.#send(), COALESCE_MS);
  }

  /** The user looked: what had finished is old news. */
  seen() {
    this.#seenAt = Date.now();
    this.refresh();
  }

  #roam(favourite: RoamingPet | null) {
    const canExplore = this.#window?.isVisible() && !this.#suspended && this.#dock === 'free' && this.#sent?.mood === 'idle';
    if (favourite !== this.#favourite || !canExplore) {
      this.#guests?.destroy();
      this.#guests = undefined;
    }
    this.#favourite = favourite;
    if (!favourite || this.#guests || !canExplore) return;
    const area = workAreaFor(this.#anchor);
    if (area.width >= GUEST_SIZE && area.height >= GUEST_SIZE) this.#guests = new CompanionRoam(PAGE, favourite, area, this.#anchor);
  }

  /** Out of the way of a screenshot. */
  suspend(suspended: boolean) {
    this.#suspended = suspended;
    if (suspended) this.#window?.hide();
    else this.#window?.showInactive();
    this.#syncPreviews();
    this.#roam(this.#favourite);
  }

  #trusted(event: IpcMainEvent | IpcMainInvokeEvent) {
    return this.#window && event.sender === this.#window.webContents && event.senderFrame === event.sender.mainFrame && event.senderFrame.url.split(/[?#]/)[0] === pathToFileURL(PAGE).href;
  }

  #handle(channel: string, run: (shown: CompanionRow, current: CompanionRow, ...args: unknown[]) => void | Promise<void>) {
    ipcMain.handle(channel, (event, id: unknown, ...args: unknown[]) => {
      if (!this.#trusted(event)) throw new Error('Unknown sender');
      const shown = this.#sent?.sessions?.find(row => row.id === id);
      if (!shown) throw new Error('Session not shown.');
      this.#send();
      const current = this.#sent?.sessions?.find(row => row.id === id);
      if (!current) throw new Error('Session no longer available.');
      return run(shown, current, ...args);
    });
  }

  #on(channel: string, run: (...args: unknown[]) => void) {
    ipcMain.on(channel, (event: IpcMainEvent, ...args: unknown[]) => {
      if (this.#trusted(event)) run(...args);
    });
  }

  #create() {
    const saved = this.#host.position();
    const position = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : undefined;
    const area = position ? workAreaFor(position) : screen.getPrimaryDisplay().workArea;
    this.#cards = 0;
    this.#sessionSize = null;
    const { anchor, bounds } = companionBounds(position ?? { x: area.x + area.width, y: area.y + area.height }, area, this.#cards);
    this.#anchor = anchor;
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      transparent: true,
      backgroundColor: '#00000000',
      frame: false,
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      // A click on it must not take the keyboard from whatever the user is typing in.
      focusable: false,
      acceptFirstMouse: true,
      title: 'Arkride companion',
      webPreferences: { preload: join(__dirname, 'companionPreload.cjs'), sandbox: true, contextIsolation: true },
    });
    this.#window = window;
    this.events = new PetEvents(() => this.refresh());
    this.#seenAt = Date.now();
    this.#sent = undefined;
    window.setIgnoreMouseEvents(true, { forward: true });
    // Without `skipTransformProcessType`, macOS hides the Dock icon.
    if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    window.once('ready-to-show', () => {
      if (!this.#suspended) window.showInactive();
    });
    const reset = () => {
      this.#ready = false;
      this.#syncPreviews();
      this.#roam(null);
    };
    window.on('closed', () => {
      if (this.#window !== window) return;
      this.#window = null;
      reset();
    });
    const visibilityChanged = () => {
      this.#syncPreviews();
      this.#roam(this.#favourite);
    };
    window.on('hide', visibilityChanged);
    window.on('show', visibilityChanged);
    window.webContents.on('did-start-loading', reset);
    window.webContents.on('render-process-gone', reset);
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    void window.loadFile(PAGE);
  }

  #send() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    if (!this.#window) return;
    if (this.#host.focused()) {
      this.#seenAt = Date.now();
      this.#awaySince = undefined;
    } else this.#awaySince ??= Date.now();
    const sessions = this.#host.sessions();
    const { state, sessionId } = companionState(sessions, this.#seenAt);
    state.awaySince = this.#awaySince;
    state.petEvents = this.events?.recent;
    state.project = sessions.find(session => session.id === sessionId)?.project ?? state.petEvents?.at(-1)?.project;
    this.#shown = sessionId;
    if (isDeepStrictEqual(state, this.#sent)) return;
    this.#sent = state;
    if (state.mood !== 'idle') this.#roam(null);
    const cards = state.companions?.length ?? 0;
    if (cards !== this.#cards) {
      this.#cards = cards;
      if (!this.#sessionSize) this.#place();
    }
    this.#window.webContents.send('companion:state', state);
  }

  #setSessionSize(size: CompanionSessionSize | null) {
    if (size === this.#sessionSize) return;
    this.#sessionSize = size;
    this.#place();
  }

  /** Always with its size: Windows changes it between displays of different scaling. */
  #place() {
    const owner = this.#dock === 'window' ? this.#host.mainWindow()?.getBounds() : undefined;
    const area = owner ? screen.getDisplayMatching(owner).workArea : workAreaFor(this.#anchor);
    const { anchor, bounds } = this.#dock === 'free' ? companionBounds(this.#anchor, area, this.#cards) : dockedCompanion(area, owner, this.#cards);
    if (this.#dock === 'free') this.#anchor = anchor;
    this.#window!.setBounds(this.#sessionSize ? sessionBounds(anchor, area, this.#sessionSize) : bounds);
    this.#previews.relocate(this.#window!);
    this.#guests?.relocate(area, this.#anchor);
  }

  #move(dx: number, dy: number) {
    if (this.#sessionSize) return;
    this.#roam(null);
    // The display under the pointer, so that a drag can cross from one to the next.
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    this.#dock = 'free';
    const { anchor, bounds } = movedCompanion(this.#window!.getBounds(), dx, dy, workArea, this.#cards);
    this.#anchor = anchor;
    this.#window!.setBounds(bounds);
    this.#previews.relocate(this.#window!);
    this.#host.savePosition(this.#anchor);
  }
}
