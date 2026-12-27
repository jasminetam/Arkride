/** Injected into the isolated world. Keep each function self-contained. */
export function screenshotClip(fullPage: boolean, selector: string | null) {
  let x = scrollX;
  let y = scrollY;
  let width = innerWidth;
  let height = innerHeight;
  if (selector) {
    let element: Element | null;
    try {
      element = document.querySelector(selector);
    } catch {
      return { error: 'Invalid screenshot selector.' };
    }
    if (!element) return { error: 'No element matches the screenshot selector.' };
    const rect = element.getBoundingClientRect();
    if (rect.right <= rect.left || rect.bottom <= rect.top) return { error: 'The screenshot area is empty.' };
    x = Math.max(0, Math.floor(rect.left + scrollX));
    y = Math.max(0, Math.floor(rect.top + scrollY));
    width = Math.ceil(rect.right + scrollX) - x;
    height = Math.ceil(rect.bottom + scrollY) - y;
  } else if (fullPage) {
    x = y = 0;
    width = Math.max(width, document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0);
    height = Math.max(height, document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0);
  }
  if (width <= 0 || height <= 0) return { error: 'The screenshot area is empty.' };
  if (width > 16384 || height > 16384 || width * height > 32_000_000) return { error: 'The page is too large to capture. Use a smaller selector or the viewport.' };
  // CDP applies the device scale after the clip scale. Return one pixel per CSS pixel.
  return { clip: { x, y, width, height, scale: 1 / devicePixelRatio } };
}

export function pageMetrics() {
  const root = document.documentElement;
  return {
    width: innerWidth,
    height: innerHeight,
    scrollX,
    scrollY,
    pageWidth: Math.max(root.scrollWidth, document.body?.scrollWidth ?? 0),
    pageHeight: Math.max(root.scrollHeight, document.body?.scrollHeight ?? 0),
    devicePixelRatio,
  };
}

export function pageVitals() {
  function buffered(type: string) {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return [];
    const observer = new PerformanceObserver(() => {});
    observer.observe({ type, buffered: true });
    const entries = observer.takeRecords();
    observer.disconnect();
    return entries;
  }
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const shifts = buffered('layout-shift') as (PerformanceEntry & { hadRecentInput: boolean; value: number })[];
  let cls = 0;
  let windowScore = 0;
  let first = 0;
  let last = 0;
  for (const shift of shifts) {
    if (shift.hadRecentInput) continue;
    if (!windowScore || shift.startTime - last >= 1000 || shift.startTime - first >= 5000) {
      first = shift.startTime;
      windowScore = 0;
    }
    last = shift.startTime;
    windowScore += shift.value;
    cls = Math.max(cls, windowScore);
  }
  return {
    ttfbMs: navigation?.responseStart,
    domContentLoadedMs: navigation?.domContentLoadedEventEnd,
    loadMs: navigation?.loadEventEnd,
    fcpMs: performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime,
    lcpMs: buffered('largest-contentful-paint').at(-1)?.startTime,
    cls,
  };
}

/** Only discover tool names; never execute page-provided tools or return their schemas. */
export async function webmcpList() {
  const { modelContextTesting } = navigator as Navigator & { modelContextTesting?: { listTools(): { name: string }[] | Promise<{ name: string }[]> } };
  const names = new Set<string>();
  if (modelContextTesting?.listTools) {
    for (const tool of await modelContextTesting.listTools()) {
      names.add(tool.name.slice(0, 128));
      if (names.size >= 100) break;
    }
  }
  for (const form of document.querySelectorAll('form[toolname]')) {
    if (names.size >= 100) break;
    const name = form.getAttribute('toolname')?.trim();
    if (name) names.add(name.slice(0, 128));
  }
  return { discovery: modelContextTesting?.listTools ? 'registered and declarative' : 'declarative forms only', tools: [...names] };
}
