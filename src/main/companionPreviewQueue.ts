import type { BrowserPreview } from '../shared/browserPreview.ts';

type Send = (tabId: number, frame: BrowserPreview | null) => void;

/** Once connected, retain only the active tab IDs; the renderer owns the replay buffer. */
export class CompanionPreviewQueue {
  #tabs = new Map<number, BrowserPreview[] | undefined>();
  #send?: Send;

  get size() {
    return this.#tabs.size;
  }

  update(tabId: number, preview: BrowserPreview | null, now = performance.now()) {
    if (!preview) {
      if (this.#tabs.delete(tabId)) this.#send?.(tabId, null);
      return;
    }
    const frame = { ...preview, capturedAt: now };
    if (this.#send) {
      this.#tabs.set(tabId, undefined);
      this.#send(tabId, frame);
      return;
    }
    const pending = this.#tabs.get(tabId) ?? [];
    if (pending.at(-1)?.replay) pending.pop();
    if (!frame.replay) {
      while (pending.length >= 13 || (pending.length && pending[0]!.capturedAt! < now - 2000)) pending.shift();
    }
    pending.push(frame);
    this.#tabs.set(tabId, pending);
  }

  connect(send: Send) {
    this.#send = send;
    for (const [id, pending] of this.#tabs) {
      if (pending) for (const frame of pending) send(id, frame);
      this.#tabs.set(id, undefined);
    }
  }

  clear() {
    this.#send = undefined;
    this.#tabs.clear();
  }
}
