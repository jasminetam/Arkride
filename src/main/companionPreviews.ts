import { BrowserWindow, screen } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { BrowserPreview } from '../shared/browserPreview.ts';
import { previewBounds } from './companionPreviewBounds.ts';
import { CompanionPreviewQueue } from './companionPreviewQueue.ts';

/** Only this window receives frames. */
export class CompanionPreviews {
  #window?: BrowserWindow;
  #ready = false;
  #frames = new CompanionPreviewQueue();

  update(page: string, pet: BrowserWindow, tabId: number, preview: BrowserPreview | null) {
    const previous = this.#frames.size;
    this.#frames.update(tabId, preview);
    if (previous === this.#frames.size) return;
    if (!this.#frames.size) {
      // A new action on the same tab clears its replay and sends a fresh frame in one turn.
      queueMicrotask(() => {
        if (!this.#frames.size) this.destroy();
      });
    } else if (!this.#window) this.#create(page, this.#bounds(pet));
    else this.relocate(pet);
  }

  destroy() {
    const window = this.#window;
    this.#window = undefined;
    this.#ready = false;
    this.#frames.clear();
    if (window && !window.isDestroyed()) window.destroy();
  }

  #bounds(pet: BrowserWindow) {
    const bounds = pet.getBounds();
    return previewBounds(bounds, screen.getDisplayMatching(bounds).workArea, this.#frames.size);
  }

  relocate(pet: BrowserWindow) {
    if (this.#frames.size) this.#window?.setBounds(this.#bounds(pet));
  }

  #create(page: string, bounds: Electron.Rectangle) {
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
      focusable: false,
      title: 'Arkride browser previews',
      webPreferences: { preload: join(__dirname, 'companionPreload.cjs'), sandbox: true, contextIsolation: true },
    });
    this.#window = window;
    window.setIgnoreMouseEvents(true);
    if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    const contents = window.webContents;
    const close = () => {
      if (this.#window === window) this.destroy();
    };
    window.once('closed', close);
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', event => event.preventDefault());
    contents.once('render-process-gone', close);
    contents.ipc.on('companion:ready', event => {
      if (this.#window !== window || this.#ready || event.senderFrame !== contents.mainFrame || event.senderFrame.url !== `${pathToFileURL(page).href}?previews=1`) return;
      this.#ready = true;
      contents.once('did-start-loading', close);
      this.#frames.connect((id, frame) => contents.send('companion:preview', id, frame));
      window.showInactive();
    });
    void window.loadFile(page, { query: { previews: '1' } }).catch(close);
  }
}
