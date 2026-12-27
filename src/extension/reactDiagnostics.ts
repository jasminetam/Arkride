import type { BrowserToolArgs } from '../shared/browser.ts';
import { controllable } from './args.ts';

type Send = (method: string, params?: object) => Promise<unknown>;
interface Fiber {
  tag: number;
  flags: number;
  type?: { name?: string; displayName?: string; render?: { name?: string }; type?: { name?: string } };
  child?: Fiber;
  sibling?: Fiber;
  alternate?: Fiber;
  memoizedState?: { dehydrated?: unknown };
  memoizedProps?: object;
}
interface Root {
  current: Fiber;
}
interface Component {
  nodeId: number;
  parentId: number | null;
  name: string;
  renders: number;
  propCount: number;
  suspense?: 'pending' | 'resolved' | 'dehydrated';
}
interface Controller {
  read(action: string, nodeId?: number): string;
  dispose(): void;
}

/** Serialized alone by the debugger. No argument from a tool call is executable source. */
function installReact(key: string, origin: string) {
  if (window !== window.top || location.origin !== origin) return;
  const world = window as unknown as Record<string, unknown>;
  const hookName = '__REACT_DEVTOOLS_GLOBAL_HOOK__';
  if (hookName in world) return;
  const roots = new Map<Root, Component[]>();
  const counts = new WeakMap<Fiber, { id: number; renders: number; last: Fiber }>();
  let nextId = 0;
  let renderers = 0;
  let commits = 0;
  let active = true;
  const hook = {
    supportsFiber: true,
    inject: () => ++renderers,
    onCommitFiberUnmount(_renderer: number, fiber: Fiber) {
      counts.delete(fiber);
      if (fiber.alternate) counts.delete(fiber.alternate);
    },
    onCommitFiberRoot(_renderer: number, root: Root) {
      if (!active) return;
      if (!root.current.child) {
        roots.delete(root);
        return;
      }
      if (!roots.has(root) && roots.size >= 10) return;
      commits++;
      const nodes: Component[] = [];
      const stack: { fiber: Fiber; parentId: number | null }[] = [{ fiber: root.current.child, parentId: null }];
      for (let visited = 0; stack.length && visited < 3000 && nodes.length < 300; visited++) {
        const { fiber, parentId } = stack.pop()!;
        if (fiber.sibling) stack.push({ fiber: fiber.sibling, parentId });
        let parent = parentId;
        // Function, class, forwardRef, Suspense and memo fibers. Skip host elements and text.
        if ([0, 1, 11, 13, 14, 15].includes(fiber.tag)) {
          let stats = counts.get(fiber) ?? (fiber.alternate && counts.get(fiber.alternate));
          if (!stats) stats = { id: ++nextId, renders: 1, last: fiber };
          // React swaps alternates on update. PerformedWork (bit 0) excludes memo bailouts.
          else if (stats.last !== fiber && fiber.flags & 1) stats.renders++;
          stats.last = fiber;
          counts.set(fiber, stats);
          parent = stats.id;
          const type = fiber.type;
          const name = type?.displayName ?? type?.name ?? type?.render?.name ?? type?.type?.name;
          const node: Component = {
            nodeId: parent,
            parentId,
            name: typeof name === 'string' && /^[A-Za-z_$][\w$.-]{0,79}$/.test(name) ? name : 'Anonymous',
            renders: stats.renders,
            propCount: Object.keys(fiber.memoizedProps ?? {}).length,
          };
          if (fiber.tag === 13) {
            node.name = 'Suspense';
            node.suspense = fiber.memoizedState?.dehydrated ? 'dehydrated' : fiber.memoizedState ? 'pending' : 'resolved';
          }
          nodes.push(node);
        }
        if (fiber.child) stack.push({ fiber: fiber.child, parentId: parent });
      }
      roots.set(root, nodes);
    },
  };
  function dispose() {
    active = false;
    roots.clear();
    window.removeEventListener('pagehide', dispose);
    if (world[hookName] === hook) delete world[hookName];
    if (world[key] === controller) delete world[key];
  }
  const controller: Controller = {
    dispose,
    read(action, nodeId) {
      const nodes = [...roots.values()].flat().slice(0, 300);
      if (action === 'reactInspect') return JSON.stringify(nodes.find(node => node.nodeId === nodeId) ?? null);
      if (action === 'reactSuspense') return JSON.stringify(nodes.filter(node => node.suspense));
      if (action === 'reactRenders') return JSON.stringify({ commits, nodes: nodes.map(({ nodeId, name, renders }) => ({ nodeId, name, renders })) });
      return JSON.stringify({ renderers, commits, nodes });
    },
  };
  Object.defineProperty(world, hookName, { configurable: true, value: hook });
  Object.defineProperty(world, key, { configurable: true, value: controller });
  window.addEventListener('pagehide', dispose, { once: true });
}

function queryReact(key: string, action: string, nodeId?: number) {
  const world = window as unknown as Record<string, Controller>;
  const controller = world[key];
  if (!controller) return null;
  if (action === 'dispose') {
    controller.dispose();
    return null;
  }
  return controller.read(action, nodeId);
}

const sessions = new Map<number, string>();

export function forgetReact(tabId: number) {
  const key = sessions.get(tabId);
  if (!key) return;
  sessions.delete(tabId);
  void chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: queryReact, args: [key, 'dispose'] }).catch(() => {}); // The document may already be gone.
}

async function reload(tabId: number, signal: AbortSignal, send: Send) {
  const loaded = Promise.withResolvers<void>();
  const updated = (id: number, change: { status?: string }) => {
    if (id === tabId && change.status === 'complete') loaded.resolve();
  };
  const abort = () => loaded.reject(signal.reason);
  const timeout = setTimeout(() => loaded.reject(new Error('React diagnostics timed out waiting for reload.')), 15_000);
  chrome.tabs.onUpdated.addListener(updated);
  signal.addEventListener('abort', abort, { once: true });
  try {
    await Promise.all([send('Page.reload'), loaded.promise]);
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    chrome.tabs.onUpdated.removeListener(updated);
  }
}

export async function reactAction(tabId: number, args: BrowserToolArgs, signal: AbortSignal, send: Send): Promise<string> {
  signal.throwIfAborted();
  if (args.action === 'reactEnable') {
    const { url } = await chrome.tabs.get(tabId);
    if (!url || !controllable(url) || !/^https?:/.test(url)) throw new Error('React diagnostics need an HTTP or HTTPS page.');
    signal.throwIfAborted();
    forgetReact(tabId);
    const key = `arkrideReact_${crypto.randomUUID()}`;
    const source = `(${installReact.toString()})(${JSON.stringify(key)},${JSON.stringify(new URL(url).origin)})`;
    const registration = await send('Page.addScriptToEvaluateOnNewDocument', { source });
    if (!registration || typeof registration !== 'object' || !('identifier' in registration) || typeof registration.identifier !== 'string') throw new Error('React hook registration failed.');
    const { identifier } = registration;
    sessions.set(tabId, key);
    try {
      signal.throwIfAborted();
      await reload(tabId, signal, send);
    } catch (error) {
      forgetReact(tabId);
      throw error;
    } finally {
      await chrome.debugger.sendCommand({ tabId }, 'Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(() => {}); // Detach removes the registration too.
    }
  }
  signal.throwIfAborted();
  const key = sessions.get(tabId);
  if (!key) throw new Error('Run reactEnable to reload this tab with React diagnostics.');
  const [answer] = await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: queryReact, args: [key, args.action, args.nodeId ?? 0] });
  signal.throwIfAborted();
  if (!answer?.result) {
    forgetReact(tabId);
    throw new Error('React diagnostics are unavailable. The document changed or another React DevTools hook is installed.');
  }
  if (answer.result === 'null') throw new Error('Unknown React node. Run reactTree again.');
  if (args.action === 'reactEnable') return 'Reloaded with React diagnostics enabled until navigation or debugger detach.';
  return answer.result;
}
