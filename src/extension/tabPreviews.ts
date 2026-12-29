import { BROWSER_PREVIEW_MAX_LENGTH } from '../shared/browserPreview.ts';
import { controllable } from './args.ts';
import { publicId } from './tabIds.ts';

export type PreviewSink = (preview: { id: number; tabId: number; webp: string }) => void;

// CDP's scaled clip temporarily resizes the page, changing layout and even the target of a click.
async function thumbnail(data: string) {
  const raw = atob(data);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
  try {
    // Keep the replay's video dimensions stable while Chrome's debugging notice slides in.
    if (image.width === 480 && image.height === 300) return data;
    const canvas = new OffscreenCanvas(480, 300);
    const scale = Math.min(canvas.width / image.width, canvas.height / image.height);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d', { alpha: false })!.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.55 });
    const reader = new FileReader();
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
    return promise;
  } finally {
    image.close();
  }
}

interface Stream {
  id: number;
  busy?: symbol;
  finished: boolean;
  timer?: number;
}

/** One outstanding capture per target. A fast tool can finish before Chrome returns its frame. */
export class TabPreviews {
  #streams = new Map<number, Stream>();
  #sink: PreviewSink | null = null;
  #attach: (tabId: number) => Promise<void>;
  #release: (tabId: number) => void;

  constructor(attach: (tabId: number) => Promise<void>, release: (tabId: number) => void) {
    this.#attach = attach;
    this.#release = release;
  }

  setSink(sink: PreviewSink | null) {
    this.#sink = sink;
    if (!sink) this.clear();
  }

  start(id: number, tabId: number) {
    const previous = this.#streams.get(tabId);
    if (!this.#sink || previous?.id === id) return;
    if (!this.#streams.size) chrome.tabs.onRemoved.addListener(this.stop);
    clearTimeout(previous?.timer);
    // A rapid sequence of actions on the same tab waits for just the one outstanding frame.
    const stream = { id, busy: previous?.busy, finished: false };
    this.#streams.set(tabId, stream);
    if (!stream.busy) void this.#capture(tabId, stream);
  }

  finish(tabId: number) {
    const stream = this.#streams.get(tabId);
    if (!stream) return;
    stream.finished = true;
    clearTimeout(stream.timer);
    stream.timer = self.setTimeout(this.stop, 500, tabId);
    if (!stream.busy) void this.#capture(tabId, stream);
  }

  clear(id?: number) {
    for (const [tabId, stream] of this.#streams) if (id === undefined || stream.id === id) this.stop(tabId);
  }

  stop = (tabId: number) => {
    const stream = this.#streams.get(tabId);
    if (!stream) return;
    clearTimeout(stream.timer);
    this.#streams.delete(tabId);
    if (!this.#streams.size) chrome.tabs.onRemoved.removeListener(this.stop);
    this.#release(tabId);
  };

  async #capture(tabId: number, stream: Stream) {
    const current = () => this.#streams.get(tabId) === stream;
    const started = performance.now();
    const capture = Symbol();
    stream.busy = capture;
    let final = stream.finished;
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!current() || !controllable(tab.url) || (tab.pendingUrl && !controllable(tab.pendingUrl))) return;
      await this.#attach(tabId);
      if (!current()) {
        if (!this.#streams.has(tabId)) this.#release(tabId);
        return;
      }
      // Attaching can span a navigation. Check the committed page again before requesting pixels.
      const page = await chrome.tabs.get(tabId);
      if (!current() || !controllable(page.url) || (page.pendingUrl && !controllable(page.pendingUrl))) return;
      final = stream.finished;
      const { data } = (await chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', {
        format: 'webp',
        quality: 55,
        captureBeyondViewport: false,
      })) as { data: string };
      if (!current() || !data) return;
      const webp = await thumbnail(data);
      if (current() && webp.length <= BROWSER_PREVIEW_MAX_LENGTH) this.#sink?.({ id: stream.id, tabId: publicId(tabId), webp });
    } catch {
      // A busy, navigating or externally debugged page must not hold up the tool.
    } finally {
      stream.busy = undefined;
      const next = this.#streams.get(tabId);
      if (next?.busy === capture) void this.#capture(tabId, next);
      else if (next === stream) {
        if (final) this.stop(tabId);
        else if (stream.finished) void this.#capture(tabId, stream);
        else stream.timer = self.setTimeout(() => void this.#capture(tabId, stream), Math.max(0, 1000 / 6 - (performance.now() - started)));
      }
    }
  }
}
