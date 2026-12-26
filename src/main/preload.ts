import { contextBridge, ipcRenderer, type IpcRendererEvent, webUtils } from 'electron';
import type { Browser, BrowserActionRequest, BrowserStatus, TabState } from '../shared/browser.ts';
import type { LiveRoots, LiveViewAction, LiveViewState, ServeState, TerminalEvent, TerminalState } from '../shared/live.ts';
import type { ImageAttachment, Push } from '../shared/types.ts';
import type { Handlers } from './main.ts';

export interface Bridge {
  browserAccess?: (action: BrowserActionRequest, id?: string) => Promise<BrowserStatus>;
  onBrowserTabs?: (listener: (state: TabState) => void) => void;
  /** Where a chosen or dropped file is on disk, or '' for one that is nowhere, like a pasted picture. */
  pathFor?: (file: File) => string;
  /** A picture of the screen the window is on, taken with the window out of the way. */
  screenshot?: () => Promise<ImageAttachment>;
  /** Available to both local composers, never the hosted web client. */
  browser?: Browser;
  /** The Live tab: a terminal per session and the window's browser for local servers. Desktop only. */
  live?: {
    /** Scans the session's working folder; with the current choice. */
    roots(id: string): Promise<LiveRoots>;
    selectRoot(id: string, relative: string): Promise<LiveRoots>;
    /** The system's folder dialog; null when cancelled. */
    pickRoot(id: string): Promise<LiveRoots | null>;
    /** Serves the chosen root's files on this computer. */
    serveStart(id: string): Promise<ServeState>;
    serveStop(id: string): Promise<null>;
    serveStatus(id: string): Promise<ServeState | null>;
    terminalStatus(id: string): Promise<TerminalState | null>;
    /** In the chosen root. */
    terminalStart(id: string): Promise<TerminalState>;
    terminalInput(id: string, line: string): Promise<void>;
    terminalStop(id: string): Promise<TerminalState | null>;
    terminalClear(id: string): Promise<void>;
    /** Returns the unsubscribe. */
    onTerminal(listener: (event: TerminalEvent) => void): () => void;
    view(action: LiveViewAction): Promise<LiveViewState>;
    /** Returns the unsubscribe. */
    onView(listener: (state: LiveViewState) => void): () => void;
  };
  call<K extends keyof Handlers>(method: K, ...args: Parameters<Handlers[K]>): Promise<Awaited<ReturnType<Handlers[K]>>>;
  onPush(listener: (message: Push) => void): void;
}

function subscribe<T>(channel: string, listener: (value: T) => void) {
  const forward = (_event: IpcRendererEvent, value: T) => listener(value);
  ipcRenderer.on(channel, forward);
  return () => void ipcRenderer.removeListener(channel, forward);
}

const bridge: Bridge = {
  browserAccess: (action, id) => ipcRenderer.invoke('browserAccess', action, id),
  onBrowserTabs: listener => {
    let updated = false;
    ipcRenderer.on('browserTabs', (_event, state: TabState) => {
      updated = true;
      listener(state);
    });
    void ipcRenderer.invoke('browserTabs').then(state => {
      if (!updated) listener(state);
    });
  },
  pathFor: file => webUtils.getPathForFile(file),
  screenshot: () => ipcRenderer.invoke('screenshot'),
  live: {
    roots: id => ipcRenderer.invoke('liveRoot', 'list', id),
    selectRoot: (id, relative) => ipcRenderer.invoke('liveRoot', 'select', id, relative),
    pickRoot: id => ipcRenderer.invoke('liveRoot', 'pick', id),
    serveStart: id => ipcRenderer.invoke('liveServe', 'start', id),
    serveStop: id => ipcRenderer.invoke('liveServe', 'stop', id),
    serveStatus: id => ipcRenderer.invoke('liveServe', 'status', id),
    terminalStatus: id => ipcRenderer.invoke('terminal', 'status', id),
    terminalStart: id => ipcRenderer.invoke('terminal', 'start', id),
    terminalInput: (id, line) => ipcRenderer.invoke('terminal', 'input', id, line),
    terminalStop: id => ipcRenderer.invoke('terminal', 'stop', id),
    terminalClear: id => ipcRenderer.invoke('terminal', 'clear', id),
    onTerminal: listener => subscribe('terminal', listener),
    view: action => ipcRenderer.invoke('liveView', action),
    onView: listener => subscribe('liveView', listener),
  },
  call: (method, ...args) => ipcRenderer.invoke('call', method, args),
  onPush: listener => void ipcRenderer.on('push', (_event, message: Push) => listener(message)),
};

contextBridge.exposeInMainWorld('arkride', bridge);
