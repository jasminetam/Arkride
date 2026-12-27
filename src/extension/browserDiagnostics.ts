import type { BrowserAction } from '../shared/browser.ts';

interface Diagnostics {
  console?: string[];
  requests?: string[];
}

const logs = new Map<number, Diagnostics>();

export function forgetDiagnostics(tabId: number) {
  logs.delete(tabId);
}

export async function diagnostics(tabId: number, action: BrowserAction, enable: (method: string) => Promise<unknown>) {
  const network = action === 'requests' || action === 'clearRequests';
  const field = network ? 'requests' : 'console';
  let log = logs.get(tabId);
  if (!log) {
    log = {};
    logs.set(tabId, log);
  }
  // Runtime.enable replays earlier messages. Only keep events after the opt-in completes.
  if (!log[field]) {
    await enable(network ? 'Network.enable' : 'Runtime.enable');
    log[field] = [];
  }
  const entries = log[field];
  if (action === 'clearConsole' || action === 'clearRequests') {
    entries.length = 0;
    return `Cleared Arkride's ${field} history.`;
  }
  const selected = action === 'errors' ? entries.filter(line => line.startsWith('error ') || line.startsWith('exception ')) : entries;
  return selected.join('\n') || `Recording ${field} metadata until debugger detach. No matching events yet.`;
}

function append(log: string[], line: string) {
  if (log.length === 100) log.shift();
  log.push(line);
}

// Never retain page-provided messages, argument values, URL paths, headers, bodies or stack traces.
export function recordDiagnostic(tabId: number, method: string, params?: object) {
  const log = logs.get(tabId);
  if (!log || !params) return;
  if (log.console && method === 'Runtime.consoleAPICalled') {
    const { type, args } = params as { type: string; args: unknown[] };
    append(log.console, `${type === 'assert' ? 'error' : type} (${args.length} argument${args.length === 1 ? '' : 's'})`);
  } else if (log.console && method === 'Runtime.exceptionThrown') {
    const { exceptionDetails } = params as { exceptionDetails: { lineNumber: number; columnNumber: number } };
    append(log.console, `exception at ${exceptionDetails.lineNumber + 1}:${exceptionDetails.columnNumber + 1}`);
  } else if (log.requests && method === 'Network.requestWillBeSent') {
    const { request } = params as { request: { method: string; url: string } };
    append(log.requests, `${requestMethod(request.method)} ${originOf(request.url)}`);
  } else if (log.requests && method === 'Network.responseReceived') {
    const { response, type } = params as { type: string; response: { status: number; url: string } };
    append(log.requests, `${response.status} ${type} ${originOf(response.url)}`);
  } else if (log.requests && method === 'Network.loadingFailed') {
    const { type } = params as { type: string };
    append(log.requests, `Failed ${type}`);
  }
}

export function requestMethod(method: string) {
  return /^(GET|POST|HEAD|PUT|PATCH|OPTIONS|DELETE)$/.test(method) ? method : 'OTHER';
}

export function originOf(url: string) {
  return /^https?:\/\//i.test(url) && URL.canParse(url) ? new URL(url).origin : '(non-web URL)';
}
