interface Download {
  number: number;
  state: 'inProgress' | 'completed' | 'canceled';
  receivedBytes: number;
  totalBytes: number;
  reported: boolean;
}

function describe({ number, state, receivedBytes, totalBytes }: Download) {
  return `Download ${number}: ${state}, ${receivedBytes}${totalBytes ? ` of ${totalBytes}` : ''} bytes.`;
}

/** Only Page events for this debugger target. Never read profile-wide download history or paths. */
export class TabDownloads {
  #downloads = new Map<string, Download>();
  #number = 0;
  #pending?: PromiseWithResolvers<string>;

  begin(guid: string) {
    if (this.#downloads.size === 50) this.#downloads.delete(this.#downloads.keys().next().value!);
    this.#downloads.set(guid, { number: ++this.#number, state: 'inProgress', receivedBytes: 0, totalBytes: 0, reported: false });
  }

  progress({ guid, state, receivedBytes, totalBytes }: { guid: string; state: Download['state']; receivedBytes: number; totalBytes: number }) {
    const item = this.#downloads.get(guid);
    if (!item || item.state !== 'inProgress') return;
    Object.assign(item, { state, receivedBytes, totalBytes });
    if (state !== 'inProgress' && this.#pending) {
      item.reported = true;
      this.#pending.resolve(describe(item));
      this.#pending = undefined;
    }
  }

  list() {
    return Array.from(this.#downloads.values(), describe).join('\n') || 'No downloads observed on this tab since debugger attachment.';
  }

  detach() {
    this.#pending?.reject(new Error('Debugger detached while waiting for a download.'));
    this.#pending = undefined;
    this.#downloads.clear();
  }

  async wait(signal: AbortSignal, timeout = 10_000) {
    signal.throwIfAborted();
    for (const item of this.#downloads.values()) {
      if (item.state === 'inProgress' || item.reported) continue;
      item.reported = true;
      return describe(item);
    }
    const pending = Promise.withResolvers<string>();
    this.#pending = pending;
    const abort = () => {
      if (this.#pending === pending) this.#pending = undefined;
      pending.reject(signal.reason);
    };
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => pending.reject(new Error(`No download completed on this tab within ${timeout} ms.`)), timeout);
    try {
      return await pending.promise;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (this.#pending === pending) this.#pending = undefined;
    }
  }
}
