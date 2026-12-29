import { decodeWebpKeyframe, muxWebm, vp8Size, type VideoFrameData } from '../shared/browserWebm.ts';
import { controllable } from './args.ts';
import { binaryExport } from './browserExports.ts';

const durationLimit = 60_000;
const byteLimit = 31 * 1024 * 1024; // Reserve room for WebM metadata in the 32 MiB export.
export const frameOptions = { format: 'webp', quality: 65, captureBeyondViewport: false };

function keyframe(reply: unknown) {
  const { data } = reply as { data: string };
  if (data.length > Math.ceil(byteLimit / 3) * 4) throw new Error('The tab is too large to record.');
  const frame = decodeWebpKeyframe(data);
  if (!frame) throw new Error('This browser did not provide VP8 tab frames.');
  return frame;
}

export class TabRecording {
  #frames: VideoFrameData[] = [];
  #bytes = 0;
  #start = 0;
  #duration = 0;
  #reason?: string;
  #timer?: number;
  #deadline?: number;

  get active() {
    return !this.#reason;
  }

  status() {
    return { recording: this.active, frames: this.#frames.length, durationMs: this.active ? Math.round(performance.now() - this.#start) : this.#duration, bytes: this.#bytes, reason: this.#reason };
  }

  async start(tabId: number, first: Promise<unknown>, signal: AbortSignal) {
    const reply = await first;
    signal.throwIfAborted();
    if (!this.active) throw new Error('Recording was cancelled.');
    const data = keyframe(reply);
    if (!vp8Size(data)) throw new Error('The tab did not return a valid VP8 keyframe.');
    this.#frames.push({ time: 0, data });
    this.#bytes = data.length;
    this.#start = performance.now();
    this.#deadline = self.setTimeout(() => this.#pause('60 second limit reached'), durationLimit);
    this.#timer = self.setTimeout(() => void this.#capture(tabId), 250);
  }

  async #capture(tabId: number) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (!this.active) return;
      if (!controllable(tab.url) || (tab.pendingUrl && !controllable(tab.pendingUrl))) return this.#pause('Page control unavailable');
      // The start request has finished. Keep subsequent frames scoped to its debugger attachment, not its abort signal.
      const reply = await chrome.debugger.sendCommand({ tabId }, 'Page.captureScreenshot', frameOptions);
      if (!this.active) return;
      const time = Math.round(performance.now() - this.#start);
      if (time >= durationLimit) return this.#pause('60 second limit reached');
      const data = keyframe(reply);
      if (this.#bytes + data.length > byteLimit) return this.#pause('31 MiB frame limit reached');
      const size = vp8Size(data);
      const initial = vp8Size(this.#frames[0]!.data)!;
      if (!size || size.width !== initial.width || size.height !== initial.height) return this.#pause('Viewport changed');
      this.#frames.push({ time, data });
      this.#bytes += data.length;
      this.#timer = self.setTimeout(() => void this.#capture(tabId), 250);
    } catch {
      this.#pause('The browser stopped providing tab frames');
    }
  }

  #pause(reason: string) {
    if (!this.active) return;
    clearTimeout(this.#timer);
    clearTimeout(this.#deadline);
    this.#duration = Math.min(durationLimit, Math.max((this.#frames.at(-1)?.time ?? 0) + 1, Math.round(performance.now() - this.#start)));
    this.#reason = reason;
  }

  discard() {
    this.#pause('Discarded');
    this.#frames.length = 0;
  }

  finish() {
    this.#pause('Stopped');
    const bytes = muxWebm(this.#frames, this.#duration);
    this.#frames.length = 0;
    return binaryExport('webm', bytes);
  }
}
