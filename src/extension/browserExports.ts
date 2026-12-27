import { originOf, requestMethod } from './browserDiagnostics.ts';

const MAX_BYTES = 32 * 1024 * 1024;
const TOO_LARGE = 'The export exceeds the 32 MiB limit.';

export function pdfExport(data: string) {
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  if ((data.length * 3) / 4 - padding > MAX_BYTES) throw new Error(TOO_LARGE);
  return `arkride-export:pdf:${data}`;
}

export function jsonExport(kind: 'trace' | 'cpuprofile' | 'har', value: object) {
  const json = JSON.stringify(value);
  if (json.length > MAX_BYTES) throw new Error(TOO_LARGE);
  return binaryExport(kind, new TextEncoder().encode(json));
}

export function binaryExport(kind: 'trace' | 'cpuprofile' | 'har' | 'webm', bytes: Uint8Array) {
  if (bytes.length > MAX_BYTES) throw new Error(TOO_LARGE);
  // Keep each input chunk divisible by three so only the last one gets padding.
  const chunk = 3 * 8192;
  let data = `arkride-export:${kind}:`;
  for (let i = 0; i < bytes.length; i += chunk) data += btoa(String.fromCharCode(...bytes.subarray(i, i + chunk)));
  return data;
}

interface Profile {
  nodes: {
    id: number;
    hitCount?: number;
    children?: number[];
    callFrame: { functionName: string; scriptId: string; lineNumber: number; columnNumber: number };
  }[];
  startTime: number;
  endTime: number;
  samples?: number[];
  timeDeltas?: number[];
}

/** Script URLs, dynamic function names and deoptimization text can contain page data. */
export function profileExport({ nodes, startTime, endTime, samples, timeDeltas }: Profile) {
  const clean = nodes.map(({ id, hitCount, children, callFrame }) => {
    const { functionName, scriptId, lineNumber, columnNumber } = callFrame;
    const name = ['(root)', '(idle)', '(program)', '(garbage collector)'].includes(functionName) ? functionName : `script ${scriptId}:${lineNumber + 1}:${columnNumber + 1}`;
    return { id, hitCount, children, callFrame: { functionName: name, scriptId, lineNumber, columnNumber, url: '' } };
  });
  return jsonExport('cpuprofile', { nodes: clean, startTime, endTime, samples, timeDeltas });
}

interface Request {
  startedDateTime: string;
  start: number;
  time: number;
  method: string;
  url: string;
  status: number;
  size: number;
}

/** Store only the metadata needed for a HAR waterfall, never CDP payloads. */
export class Har {
  #entries: Request[] = [];
  #active = new Map<string, Request>();
  #truncated = false;

  record(method: string, params: object) {
    const { requestId, timestamp } = params as { requestId: string; timestamp: number };
    const previous = this.#active.get(requestId);
    if (method === 'Network.requestWillBeSent') {
      const { wallTime, request, redirectResponse } = params as { wallTime: number; request: { method: string; url: string }; redirectResponse?: { status: number } };
      if (previous && redirectResponse) {
        previous.status = redirectResponse.status;
        previous.time = Math.max(0, (timestamp - previous.start) * 1000);
        this.#active.delete(requestId);
      }
      if (this.#entries.length >= 2000) {
        this.#truncated = true;
        return;
      }
      const origin = originOf(request.url);
      const entry = {
        startedDateTime: new Date(wallTime * 1000).toISOString(),
        start: timestamp,
        time: 0,
        method: requestMethod(request.method),
        url: origin.startsWith('http') ? `${origin}/` : 'about:blank',
        status: 0,
        size: -1,
      };
      this.#entries.push(entry);
      this.#active.set(requestId, entry);
    } else if (previous && method === 'Network.responseReceived') {
      const { response } = params as { response: { status: number } };
      previous.status = response.status;
    } else if (previous && (method === 'Network.loadingFinished' || method === 'Network.loadingFailed')) {
      const { encodedDataLength } = params as { encodedDataLength?: number };
      previous.size = encodedDataLength ?? -1;
      previous.time = Math.max(0, (timestamp - previous.start) * 1000);
      this.#active.delete(requestId);
    }
  }

  export() {
    const common = { httpVersion: '', headers: [], cookies: [], headersSize: -1, bodySize: -1 };
    const entries = this.#entries.map(({ startedDateTime, time, method, url, status, size }) => ({
      startedDateTime,
      time,
      request: { ...common, method, url, queryString: [] },
      response: { ...common, status, statusText: '', content: { size: 0, mimeType: '' }, redirectURL: '', _transferSize: size },
      cache: {},
      timings: { send: 0, wait: time, receive: 0 },
    }));
    return jsonExport('har', { log: { version: '1.2', creator: { name: 'Arkride', version: '1' }, entries, _truncated: this.#truncated } });
  }
}
