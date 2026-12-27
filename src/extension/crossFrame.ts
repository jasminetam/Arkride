import type { BrowserToolArgs } from '../shared/browser.ts';
import { controllable } from './args.ts';
import { domAction } from './domActions.ts';

// A browser frame id survives navigation. Only address the document that was actually listed.
const listed = new Map<number, Map<string, { documentId: string; origin: string }>>();

function forgetFrames(tabId: number) {
  listed.delete(tabId);
  if (!listed.size) chrome.tabs.onRemoved.removeListener(forgetFrames);
}

/** Serialized by chrome.scripting. The parent can read the iframe attributes even across origins. */
function frameInfo() {
  if (window === window.top) {
    const children = [];
    const frames = new Map<Window, HTMLIFrameElement>();
    for (const item of document.querySelectorAll('iframe')) {
      if (item.contentWindow) frames.set(item.contentWindow, item);
    }
    for (let index = 0; index < window.length && index < 300; index++) {
      const item = frames.get(window[index]!);
      if (item) children.push({ index, name: item.name.slice(0, 100), title: item.title.slice(0, 100), url: item.src, accessible: !!item.contentDocument });
    }
    return { children };
  }
  let index = -1;
  if (window.parent === window.top) {
    for (let i = 0; i < window.parent.length; i++) {
      if (window.parent[i] === window) {
        index = i;
        break;
      }
    }
  }
  return { index, name: window.name.slice(0, 100), title: document.title.slice(0, 100), url: location.href, origin: window.origin };
}

export async function crossFrameAction(tabId: number, args: BrowserToolArgs, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (args.action !== 'frames') {
    if (!['read', 'inspect', 'wait', 'focus', 'check', 'uncheck', 'highlight', 'scrollIntoView', 'fill'].includes(args.action)) throw new Error('This action cannot target a frame id.');
    const { frame, ...local } = args;
    const target = frame && listed.get(tabId)?.get(frame);
    if (!target) throw new Error('Unknown or expired frame. Use frames to list the current documents.');
    return domAction(tabId, local, signal, target);
  }

  const results = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, injectImmediately: true, func: frameInfo });
  signal.throwIfAborted();
  const children = new Map(results.find(item => item.frameId === 0)?.result?.children?.map(child => [child.index, child]));
  const targets = new Map<string, { documentId: string; origin: string }>();
  const rows: string[] = [];
  let remaining = 20_000 - 2;
  for (const { frameId, documentId, result } of results) {
    if (!frameId || !result?.url) continue;
    const child = children.get(result.index);
    // Inline documents are reachable by their parent labels, not by a web document id.
    if (child?.accessible && (result.url === 'about:srcdoc' || result.url === 'about:blank')) {
      child.url = '';
      continue;
    }
    children.delete(result.index);
    if (!documentId || !/^https?:/.test(result.url) || !controllable(result.url) || new URL(result.url).origin !== result.origin) continue;
    const frame = `frame:${frameId}`;
    const row = JSON.stringify({ frame, name: child?.name || result.name, title: child?.title || result.title, url: result.url.slice(0, 500), accessible: true });
    remaining -= row.length + 1;
    if (remaining < 0 || rows.length >= 300) break;
    targets.set(frame, { documentId, origin: result.origin });
    rows.push(row);
  }
  for (const { name, title, url, accessible } of children.values()) {
    if (url && (!/^https?:/.test(url) || !controllable(url))) continue;
    const row = JSON.stringify({ name, title, url: url.slice(0, 500), accessible });
    remaining -= row.length + 1;
    if (remaining < 0 || rows.length >= 300) break;
    rows.push(row);
  }
  if (targets.size) {
    if (!listed.size) chrome.tabs.onRemoved.addListener(forgetFrames);
    listed.set(tabId, targets);
  } else if (listed.has(tabId)) forgetFrames(tabId);
  return `[${rows.join(',')}]`;
}
