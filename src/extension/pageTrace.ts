type TraceEvent = { name: string; cat: string; ph: string; pid: number; tid: number; ts: number; dur: number };
type TraceResult = { error: string } | { started: true } | { discarded: true } | { traceEvents: TraceEvent[]; truncated: boolean };

/** Injected into the tab's isolated world. No page-controlled mark names or resource URLs. */
export function pageTrace(id: string, action: 'start' | 'stop' | 'discard'): TraceResult {
  const world = globalThis as typeof globalThis & { arkrideTrace?: { id: string; finish: () => { traceEvents: TraceEvent[]; truncated: boolean } } };
  if (action !== 'start') {
    if (world.arkrideTrace?.id !== id) return { error: 'The traced document changed. Start another trace.' };
    const result = world.arkrideTrace.finish();
    delete world.arkrideTrace;
    if (action === 'stop') return result;
    return { discarded: true };
  }
  world.arkrideTrace?.finish();
  const traceEvents: TraceEvent[] = [];
  let truncated = false;
  const record = (entries: PerformanceEntry[]) => {
    for (const entry of entries) {
      if (traceEvents.length >= 10000) {
        truncated = true;
        observer.disconnect();
        break;
      }
      traceEvents.push({ name: entry.entryType, cat: 'performance', ph: 'X', pid: 1, tid: 1, ts: Math.round(entry.startTime * 1000), dur: Math.round(entry.duration * 1000) });
    }
  };
  const observer = new PerformanceObserver(list => record(list.getEntries()));
  // Preserve load and first-paint timing even on an already idle page.
  record(performance.getEntriesByType('navigation'));
  record(performance.getEntriesByType('paint'));
  const entryTypes = ['longtask', 'measure', 'mark', 'resource', 'paint', 'layout-shift', 'largest-contentful-paint', 'event'];
  observer.observe({ entryTypes: entryTypes.filter(type => PerformanceObserver.supportedEntryTypes.includes(type)) });
  const discard = () => {
    if (world.arkrideTrace?.id === id) delete world.arkrideTrace;
    observer.disconnect();
  };
  addEventListener('pagehide', discard, { once: true });
  world.arkrideTrace = {
    id,
    finish() {
      removeEventListener('pagehide', discard);
      record(observer.takeRecords());
      observer.disconnect();
      return { traceEvents, truncated };
    },
  };
  return { started: true };
}
