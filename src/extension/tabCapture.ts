import type { BrowserToolArgs } from '../shared/browser.ts';
import { Har, jsonExport, pdfExport, profileExport } from './browserExports.ts';
import { pageProfile } from './pageProfile.ts';
import { pageTrace } from './pageTrace.ts';
import { TabDownloads } from './tabDownloads.ts';
import { frameOptions, TabRecording } from './tabRecording.ts';

type Send = (method: string, params?: object) => Promise<unknown>;

/** Lifetime is one debugger attachment. Chrome itself stops profiling when the target detaches. */
export class TabCapture {
  #downloads = new TabDownloads();
  #recording?: TabRecording;
  #har?: Har;
  #profile?: 'cdp' | { id: string };
  #trace?: string;

  get recordingActive() {
    return this.#recording?.active ?? false;
  }

  event(method: string, params: object) {
    if (method === 'Page.downloadWillBegin') {
      const { guid } = params as { guid: string };
      this.#downloads.begin(guid);
    } else if (method === 'Page.downloadProgress') {
      this.#downloads.progress(params as Parameters<TabDownloads['progress']>[0]);
    } else if (this.#har && method.startsWith('Network.')) this.#har.record(method, params);
  }

  detach(tabId: number) {
    this.#downloads.detach();
    this.#recording?.discard();
    this.#recording = undefined;
    this.#har = undefined;
    if (this.#profile && this.#profile !== 'cdp') {
      void chrome.scripting.executeScript({ target: { tabId }, func: pageProfile, args: [this.#profile.id, 'discard'] }).catch(() => {}); // Already gone on navigation or close.
    }
    this.#profile = undefined;
    if (this.#trace) {
      void chrome.scripting.executeScript({ target: { tabId }, func: pageTrace, args: [this.#trace, 'discard'] }).catch(() => {}); // Already gone on navigation or close.
      this.#trace = undefined;
    }
  }

  async run(tabId: number, args: BrowserToolArgs, signal: AbortSignal, send: Send) {
    signal.throwIfAborted();
    switch (args.action) {
      case 'recording':
        return JSON.stringify(this.#recording?.status() ?? { recording: false, frames: 0, durationMs: 0, bytes: 0 });
      case 'recordStart':
      case 'recordRestart': {
        if (this.#recording && args.action === 'recordStart') throw new Error('A recording already exists. Use recordStop to save it or recordRestart to discard it.');
        this.#recording?.discard();
        const recording = new TabRecording();
        this.#recording = recording;
        try {
          await recording.start(tabId, send('Page.captureScreenshot', frameOptions), signal);
          return 'Recording this tab without audio. Use recordStop to save it before debugger detach (60 seconds or 31 MiB of frames).';
        } catch (error) {
          recording.discard();
          if (this.#recording === recording) this.#recording = undefined;
          throw error;
        }
      }
      case 'recordStop': {
        if (!this.#recording) throw new Error('Start a recording on this tab first.');
        const recording = this.#recording;
        this.#recording = undefined;
        return recording.finish();
      }
      case 'downloads':
        return this.#downloads.list();
      case 'waitForDownload':
        return this.#downloads.wait(signal, args.timeout);
      case 'pdf': {
        const { data } = (await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true })) as { data: string };
        return pdfExport(data);
      }
      case 'profileStart':
        if (this.#profile) throw new Error('A CPU profile is already running on this tab.');
        try {
          await send('Profiler.enable');
          await send('Profiler.start');
          this.#profile = 'cdp';
        } catch (error) {
          // chrome.debugger exposes only a subset of CDP on some Chromium builds.
          if (!/-32601|Profiler\.(enable|start).*wasn't found/i.test(String(error))) throw error;
          signal.throwIfAborted();
          const id = crypto.randomUUID();
          this.#profile = { id };
          try {
            const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: pageProfile, injectImmediately: true, args: [id, 'start'] });
            if (!frame?.result?.started) throw new Error(frame?.result?.error ?? 'Could not start JS Self-Profiling in this document.');
          } catch (failure) {
            this.#profile = undefined;
            throw failure;
          }
          return 'JS Self-Profiling started. Use profileStop on this tab before navigation or debugger detach.';
        }
        return 'CPU profiling started. Use profileStop on this tab before debugger detach.';
      case 'profileStop': {
        if (!this.#profile) throw new Error('Start a CPU profile on this tab first.');
        if (this.#profile !== 'cdp') {
          const { id } = this.#profile;
          const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: pageProfile, injectImmediately: true, args: [id, 'stop'] });
          this.#profile = undefined;
          if (!frame?.result?.profile) throw new Error(frame?.result?.error ?? 'Could not stop JS Self-Profiling in this document.');
          return profileExport(frame.result.profile);
        }
        const { profile } = (await send('Profiler.stop')) as { profile: Parameters<typeof profileExport>[0] };
        this.#profile = undefined;
        await send('Profiler.disable');
        return profileExport(profile);
      }
      case 'harStart':
        if (this.#har) throw new Error('A HAR is already recording on this tab.');
        await send('Network.enable');
        this.#har = new Har();
        return 'Recording up to 2000 requests with redacted URLs and no headers or bodies. Use harStop on this tab before debugger detach.';
      case 'harStop': {
        if (!this.#har) throw new Error('Start a HAR on this tab first.');
        const har = this.#har;
        this.#har = undefined;
        return har.export();
      }
      case 'traceStart':
      case 'traceStop': {
        const start = args.action === 'traceStart';
        if (start && this.#trace) throw new Error('A performance trace is already running on this tab.');
        if (!start && !this.#trace) throw new Error('Start a performance trace on this tab first.');
        const id = this.#trace ?? crypto.randomUUID();
        this.#trace = id;
        try {
          const [frame] = await chrome.scripting.executeScript({ target: { tabId }, func: pageTrace, injectImmediately: true, args: [id, start ? 'start' : 'stop'] });
          const result = frame?.result;
          if (!result) throw new Error('The document changed during tracing.');
          if ('error' in result) throw new Error(result.error);
          if ('started' in result) return 'Recording up to 10000 performance entries. Use traceStop before navigation or debugger detach.';
          this.#trace = undefined;
          return jsonExport('trace', result);
        } catch (error) {
          this.#trace = undefined;
          throw error;
        }
      }
      default:
        throw new Error('Unsupported browser capture action.');
    }
  }
}
