import type { BrowserToolArgs, BrowserToolContent } from '../shared/browser.ts';
import { browserActionLabel, type BrowserActivity } from '../shared/browserActivity.ts';
import { checkPage, controllable, parseArgs } from './args.ts';
import { diagnostics, forgetDiagnostics, recordDiagnostic } from './browserDiagnostics.ts';
import { crossFrameAction } from './crossFrame.ts';
import { domAction } from './domActions.ts';
import { HeldInput } from './heldInput.ts';
import { installPage, type PageApi, type Spot } from './page.ts';
import { pageMetrics, pageVitals, screenshotClip } from './pageMeasurements.ts';
import { ToolQueue } from './queue.ts';
import { forgetReact, reactAction } from './reactDiagnostics.ts';
import { TabCapture } from './tabCapture.ts';
import { openGroupedTab } from './tabGroups.ts';
import { localId, publicId } from './tabIds.ts';
import { TabPreviews, type PreviewSink } from './tabPreviews.ts';
import { forgetWebmcp, webmcpAction, webmcpEvent } from './webmcp.ts';

const OFF = 'Page control is off for this browser profile.';
const IDLE = 30_000;

const queue = new ToolQueue();
const listeners = new Set<() => void>();
/** Tabs this page attached the debugger to, with the timer that detaches it. */
const attached = new Map<number, number>();
const inputs = new Map<number, HeldInput>();
const attaching = new Map<number, Promise<void>>();
const previews = new TabPreviews(attachDebugger, tabId => {
  // A tool may have taken over the attachment, including for a recording or held input.
  if (attached.has(tabId) && !inputs.has(tabId)) detach(tabId);
});
const captures = new Map<number, TabCapture>();
/** The dialogs that hold up their page, as told to the agent. Seen while the debugger is attached. */
const dialogs = new Map<number, string>();
const dialogListeners = new Set<(tabId: number) => void>();
/** Tabs that may show the cursor. */
const pointed = new Set<number>();
let on = false;

/** The page opened a dialog and stands still until it is answered. */
class DialogOpened extends Error {}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const text = (value: string): BrowserToolContent[] => [{ type: 'text', text: value }];
const oneLine = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

// Activity belongs to the running job, not to requests waiting in the queue.
const activityListeners = new Set<(activity: BrowserActivity | null) => void>();
let working: { id: number; signal: AbortSignal; activity: BrowserActivity; tabId?: number; overlay?: boolean; timer?: number } | undefined;

export const currentActivity = () => working?.activity ?? null;
export const isWorkingOn = (tabId: number) => working?.tabId === tabId;

export function subscribeActivity(listener: (activity: BrowserActivity | null) => void) {
  activityListeners.add(listener);
  return () => void activityListeners.delete(listener);
}

function publishActivity() {
  for (const listener of activityListeners) listener(currentActivity());
}

function tabRemoved(tabId: number) {
  pointed.delete(tabId);
  if (isWorkingOn(tabId)) clearActivity();
}

function clearActivity(notify = true) {
  if (!working) return;
  const { tabId, timer, overlay } = working;
  working = undefined;
  clearTimeout(timer);
  if (tabId !== undefined) {
    chrome.tabs.onRemoved.removeListener(tabRemoved);
    if (overlay) void updateOverlay(tabId, null);
  }
  if (notify) publishActivity();
}

/** Never wait for a busy page or a dialog just to display status. */
async function updateOverlay(tabId: number, activity: BrowserActivity | null) {
  const target = { tabId };
  try {
    if (activity) {
      await chrome.scripting.executeScript({ target, injectImmediately: true, func: installPage });
      if (currentActivity() !== activity || dialogs.has(tabId)) return;
    }
    await chrome.scripting.executeScript({ target, injectImmediately: true, func: invoke, args: ['activity', [activity?.label ?? null]] });
  } catch {
    // A tab can navigate or close between injections.
  }
}

function targetActivity(signal: AbortSignal, tabId: number, tab: chrome.tabs.Tab) {
  signal.throwIfAborted();
  if (working?.signal !== signal) return;
  if (working.tabId === undefined) {
    working.tabId = tabId;
    chrome.tabs.onRemoved.addListener(tabRemoved);
  }
  if (working.activity.tabId === undefined) {
    working.activity = { tabId: publicId(tabId), label: working.activity.label };
    publishActivity();
    signal.throwIfAborted();
  }
  if (controllable(tab.url || tab.pendingUrl)) previews.start(working.id, tabId);
  else previews.stop(tabId);
  if (!dialogs.has(tabId) && controllable(tab.url)) {
    working.overlay = true;
    void updateOverlay(tabId, working.activity);
  }
}

export function setPreviews(sink: PreviewSink | null) {
  previews.setSink(sink);
  if (sink && working?.tabId !== undefined && working.timer === undefined) previews.start(working.id, working.tabId);
}

// The switch

export const controlOn = () => on;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function apply(value: boolean) {
  if (on === value) return;
  on = value;
  if (!on) disconnect(OFF);
  for (const listener of listeners) listener();
}

export function setControl(value: boolean) {
  apply(value);
  void chrome.storage.local.set({ control: value });
}

/** Call once, before connecting. */
export async function init() {
  // The side panel and the full tab share one switch. Only a stored `true` turns it on.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.control) apply(changes.control.newValue === true);
  });
  chrome.debugger.onDetach.addListener(({ tabId }, reason) => {
    if (tabId === undefined) return;
    dialogs.delete(tabId);
    forgetAttachment(tabId);
    if (!attached.has(tabId)) return;
    clearTimeout(attached.get(tabId));
    attached.delete(tabId);
    previews.stop(tabId);
    if (reason !== 'canceled_by_user') return;
    queue.clear('The user cancelled browser debugging, which turned page control off.');
    setControl(false);
  });
  chrome.debugger.onEvent.addListener(({ tabId }, method, params) => {
    if (tabId === undefined) return;
    if (method === 'Page.javascriptDialogClosed') dialogs.delete(tabId);
    recordDiagnostic(tabId, method, params);
    webmcpEvent(tabId, method, params);
    if (params) captures.get(tabId)?.event(method, params);
    if (method !== 'Page.javascriptDialogOpening') return;
    const { type, message } = params as { type: string; message: string };
    dialogs.set(tabId, `a dialog (${type}): ${JSON.stringify(oneLine(message).slice(0, 1000))}`);
    for (const listener of dialogListeners) listener(tabId);
  });
  apply((await chrome.storage.local.get('control')).control === true);
}

// The queue

export function run(id: number, input: unknown): Promise<BrowserToolContent[]> {
  if (!on) return Promise.reject(new Error(OFF));
  return queue.run(id, async signal => {
    const args = parseArgs(input);
    clearActivity(false);
    const activity: BrowserActivity = { label: browserActionLabel(args) };
    if (args.tabId !== undefined) activity.tabId = args.tabId;
    working = { id, signal, activity };
    publishActivity();
    try {
      signal.throwIfAborted();
      return await act(args, signal);
    } finally {
      if (working?.signal === signal) {
        if (working.tabId !== undefined) previews.finish(working.tabId);
        working.timer = self.setTimeout(() => {
          if (working?.signal === signal) clearActivity();
        }, 2000);
      }
    }
  });
}

export function cancel(id: number) {
  queue.cancel(id);
  previews.clear(id);
  if (working?.id === id) clearActivity();
}

/** The desktop is gone: nobody waits for the actions any more. */
export function stop() {
  previews.setSink(null);
  disconnect('Disconnected from Arkride desktop.');
}

function disconnect(reason: string) {
  queue.clear(reason);
  previews.clear();
  clearActivity();
  for (const tabId of attached.keys()) detach(tabId);
  for (const tabId of pointed) void cursors(tabId, null).catch(() => {}); // The tab may be gone.
  pointed.clear();
}

// The debugger

function releaseInput(tabId: number) {
  inputs.get(tabId)?.release((method, params) => {
    void chrome.debugger.sendCommand({ tabId }, method, params).catch(() => {}); // The target may have closed.
  });
}

function forgetAttachment(tabId: number) {
  inputs.delete(tabId);
  forgetDiagnostics(tabId);
  forgetReact(tabId);
  forgetWebmcp(tabId);
  captures.get(tabId)?.detach(tabId);
  captures.delete(tabId);
}

function detach(tabId: number) {
  clearTimeout(attached.get(tabId));
  attached.delete(tabId);
  dialogs.delete(tabId);
  releaseInput(tabId);
  forgetAttachment(tabId);
  void chrome.debugger.detach({ tabId }).catch(() => {}); // Already gone with its tab.
}

/** Dialogs and active recordings depend on the attachment that started them. */
function detachIdle(tabId: number) {
  if (dialogs.has(tabId) || captures.get(tabId)?.recordingActive) attached.set(tabId, self.setTimeout(detachIdle, IDLE, tabId));
  else detach(tabId);
}

/** Share only the Chrome attach request. Previewing needs neither focus emulation nor the layout delay. */
async function attachDebugger(tabId: number) {
  if (attached.has(tabId)) return;
  const pending = attaching.get(tabId);
  if (pending) return pending;
  const request = chrome.debugger.attach({ tabId }, '1.3');
  attaching.set(tabId, request);
  try {
    await request;
    attached.set(tabId, self.setTimeout(detachIdle, IDLE, tabId));
  } finally {
    attaching.delete(tabId);
  }
}

async function attach(tabId: number, signal: AbortSignal) {
  signal.throwIfAborted();
  let fresh = !inputs.has(tabId);
  try {
    await attachDebugger(tabId);
  } catch (error) {
    if (!/already attached/i.test((error as Error).message)) throw error;
    fresh = false;
  }
  clearTimeout(attached.get(tabId));
  attached.set(tabId, self.setTimeout(detachIdle, IDLE, tabId));
  if (!inputs.has(tabId)) inputs.set(tabId, new HeldInput());
  if (!captures.has(tabId)) captures.set(tabId, new TabCapture());
  if (signal.aborted) detach(tabId);
  signal.throwIfAborted();
  if (fresh) {
    // Fields take typing and pages show focus although the panel has it.
    await send(tabId, 'Emulation.setFocusEmulationEnabled', { enabled: true });
    // Tells of dialogs.
    await send(tabId, 'Page.enable', {});
    // The browser's debugging notice slides in and moves the page.
    await sleep(300);
  }
}

/** Waits for the page, but not while it shows a dialog or for more than 10 seconds. */
async function answered<T>(tabId: number, work: Promise<T>): Promise<T> {
  const { promise: stuck, reject } = Promise.withResolvers<never>();
  const onDialog = (opened: number) => {
    if (opened === tabId) reject(new DialogOpened(dialogs.get(tabId)));
  };
  const timer = setTimeout(() => reject(new Error('The page did not respond. It may be busy, or show a dialog that only the user can answer.')), 10_000);
  dialogListeners.add(onDialog);
  if (dialogs.has(tabId)) onDialog(tabId);
  try {
    return await Promise.race([work, stuck]);
  } finally {
    clearTimeout(timer);
    dialogListeners.delete(onDialog);
  }
}

/** Sends one command. Without a signal it goes out even after a cancel, to release what is held down. */
async function send(tabId: number, method: string, params: object, signal?: AbortSignal) {
  signal?.throwIfAborted();
  return answered(tabId, chrome.debugger.sendCommand({ tabId }, method, params));
}

// The page

async function invoke(name: string, args: unknown[]) {
  try {
    const api = globalThis.arkridePage as unknown as Record<string, (...args: unknown[]) => unknown>;
    return { value: await api[name]!(...args) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

async function page<Name extends keyof PageApi>(tabId: number, name: Name, ...args: Parameters<PageApi[Name]>) {
  const target = { tabId };
  await answered(tabId, chrome.scripting.executeScript({ target, injectImmediately: true, func: installPage }));
  const [frame] = await answered(tabId, chrome.scripting.executeScript({ target, injectImmediately: true, func: invoke, args: [name, args as unknown[]] }));
  const answer = frame?.result;
  if (!answer) throw new Error('The page changed during the action. Read it again.');
  if (answer.error !== undefined) throw new Error(answer.error);
  return answer.value as Awaited<ReturnType<PageApi[Name]>>;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id === undefined) throw new Error('This window has no active tab. Use list and pass a tabId.');
  return tab.id;
}

async function waitLoaded(tabId: number, ms: number, signal: AbortSignal) {
  const end = Date.now() + ms;
  for (;;) {
    await sleep(150);
    signal.throwIfAborted();
    const tab = await chrome.tabs.get(tabId);
    signal.throwIfAborted();
    if ((tab.status === 'complete' && !tab.pendingUrl) || Date.now() >= end) {
      targetActivity(signal, tabId, tab);
      return tab;
    }
  }
}

/** Finds the place, brings the cursor there and returns it. */
async function aim(tabId: number, args: BrowserToolArgs, signal: AbortSignal): Promise<Spot> {
  const { ref, x, y } = args;
  let spot: Spot;
  if (ref) {
    spot = await page(tabId, 'locate', ref);
  } else {
    const { width, height } = await page(tabId, 'viewport');
    spot = { x: x ?? width / 2, y: y ?? height / 2, label: '' };
    spot.label = `${Math.round(spot.x)},${Math.round(spot.y)}`;
    if (spot.x >= width || spot.y >= height) throw new Error(`${spot.label} is outside the ${width}x${height} viewport`);
  }
  signal.throwIfAborted();
  if (ref && working?.signal === signal && (args.action === 'click' || args.action === 'hover' || args.action === 'drag')) {
    working.activity = { tabId: publicId(tabId), label: browserActionLabel(args, spot.label) };
    publishActivity();
    signal.throwIfAborted();
    void updateOverlay(tabId, working.activity);
  }
  pointed.add(tabId);
  await page(tabId, 'moveCursor', spot.x, spot.y);
  signal.throwIfAborted();
  // The page may have moved under the cursor on its way.
  return ref ? page(tabId, 'locate', ref, true) : spot;
}

function mouse(tabId: number, type: string, spot: Spot, extra: Parameters<HeldInput['mouse']>[2], signal?: AbortSignal) {
  signal?.throwIfAborted();
  const input = inputs.get(tabId);
  if (!input) throw new Error('Browser debugger detached.');
  return send(tabId, 'Input.dispatchMouseEvent', input.mouse(type, spot, extra), signal);
}

async function click(tabId: number, args: BrowserToolArgs, signal: AbortSignal) {
  const spot = await aim(tabId, args, signal);
  await mouse(tabId, 'mouseMoved', spot, {}, signal);
  const button = args.button ?? 'left';
  for (let clickCount = 1; clickCount <= (args.count ?? 1); clickCount++) {
    signal.throwIfAborted();
    await page(tabId, 'pressCursor', spot.x, spot.y);
    signal.throwIfAborted();
    const pressed = mouse(tabId, 'mousePressed', spot, { button, clickCount }, signal);
    try {
      await pressed;
    } finally {
      if (inputs.has(tabId)) await mouse(tabId, 'mouseReleased', spot, { button, clickCount });
    }
  }
  return spot;
}

async function drag(tabId: number, args: BrowserToolArgs, signal: AbortSignal) {
  const start = await aim(tabId, args, signal);
  const { width, height } = await page(tabId, 'viewport');
  const x = args.toX!;
  const y = args.toY!;
  if (x >= width || y >= height) throw new Error(`${x},${y} is outside the ${width}x${height} viewport`);
  await mouse(tabId, 'mouseMoved', start, {}, signal);
  signal.throwIfAborted();
  await page(tabId, 'pressCursor', start.x, start.y);
  signal.throwIfAborted();
  let spot = start;
  const pressed = mouse(tabId, 'mousePressed', start, { button: 'left', clickCount: 1 }, signal);
  try {
    await pressed;
    const steps = Math.min(24, Math.max(2, Math.ceil(Math.hypot(x - start.x, y - start.y) / 20)));
    for (let i = 1; i <= steps; i++) {
      signal.throwIfAborted();
      const next = { x: start.x + ((x - start.x) * i) / steps, y: start.y + ((y - start.y) * i) / steps, label: '' };
      await page(tabId, 'moveCursor', next.x, next.y, true);
      signal.throwIfAborted();
      spot = next;
      await mouse(tabId, 'mouseMoved', spot, { button: 'left' }, signal);
    }
  } finally {
    if (inputs.has(tabId)) await mouse(tabId, 'mouseReleased', spot, { button: 'left', clickCount: 1 });
  }
  return `Dragged ${start.label} to ${x},${y}.`;
}

async function press(tabId: number, input: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const held = inputs.get(tabId)!;
  const down = held.key(input, true);
  try {
    await send(tabId, 'Input.dispatchKeyEvent', down, signal);
  } finally {
    if (inputs.get(tabId) === held) await send(tabId, 'Input.dispatchKeyEvent', held.key(input, false));
  }
}

async function measure<Args extends unknown[], Result>(tabId: number, func: (...args: Args) => Result, ...args: Args) {
  const [frame] = await answered(tabId, chrome.scripting.executeScript({ target: { tabId }, injectImmediately: true, func, args }));
  if (!frame?.result) throw new Error('The page changed during the action. Read it again.');
  return frame.result;
}

function cursors(tabId: number, shown: boolean | null) {
  return chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    injectImmediately: true,
    func: (visible: boolean | null) => {
      if (visible === null) globalThis.arkridePage?.removeCursor();
      else globalThis.arkridePage?.showCursor(visible);
    },
    args: [shown],
  });
}

async function screenshot(tabId: number, args: BrowserToolArgs, signal: AbortSignal): Promise<BrowserToolContent[]> {
  const { clip, error } = await measure(tabId, screenshotClip, !!args.fullPage, args.selector ?? null);
  if (!clip) throw new Error(error);
  const { format = 'png', quality } = args;
  await answered(tabId, cursors(tabId, false));
  try {
    const params = { format, clip, captureBeyondViewport: true, ...(quality === undefined ? {} : { quality }) };
    const { data } = (await send(tabId, 'Page.captureScreenshot', params, signal)) as { data: string };
    return [{ type: 'image', data, mimeType: `image/${format}` }];
  } finally {
    await answered(tabId, cursors(tabId, true));
  }
}

async function list() {
  const [tabs, [current]] = await Promise.all([chrome.tabs.query({ windowType: 'normal' }), chrome.tabs.query({ active: true, lastFocusedWindow: true })]);
  return tabs
    .filter(tab => tab.id !== undefined)
    .map(
      tab =>
        `${publicId(tab.id!)}${tab.id === current?.id ? ' [current tab]' : tab.active ? ' [active in another window]' : ''} ${JSON.stringify(oneLine(tab.title))} ${tab.url || tab.pendingUrl || ''}`,
    )
    .join('\n');
}

/** What the tab came to show, for the result line. */
async function loaded(tabId: number, signal: AbortSignal) {
  const tab = await waitLoaded(tabId, 15_000, signal);
  return text(`${tab.status === 'complete' ? 'Loaded' : 'Still loading'} tab ${publicId(tabId)} ${JSON.stringify(oneLine(tab.title))} ${tab.url || tab.pendingUrl}${dialogNote(tabId)}`);
}

const dialogNote = (tabId: number) => (dialogs.has(tabId) ? `\nThe page shows ${dialogs.get(tabId)}. Answer it with the dialog action.` : '');

async function act(args: BrowserToolArgs, signal: AbortSignal): Promise<BrowserToolContent[]> {
  const { action } = args;
  if (action === 'list') return text(await list());
  if (action === 'devices') return text('Viewport presets for emulate (width × height in CSS pixels): phone 390 × 844, tablet 768 × 1024, desktop 1440 × 900.');
  if (action === 'open') {
    const tab = await openGroupedTab(args.url!, signal);
    targetActivity(signal, tab.id!, tab);
    return loaded(tab.id!, signal);
  }

  const tabId = args.tabId === undefined ? await activeTab() : localId(args.tabId);
  signal.throwIfAborted();
  const tab = await chrome.tabs.get(tabId);
  targetActivity(signal, tabId, tab);
  if (action === 'navigate' || action === 'back' || action === 'forward' || action === 'reload' || action === 'show' || action === 'close') {
    if (tab.url?.startsWith('chrome-extension:')) throw new Error('This tab belongs to an extension. Use open, or list and another tabId.');
    if (action === 'close') {
      await chrome.tabs.remove(tabId);
      return text(`Closed tab ${publicId(tabId)} ${JSON.stringify(oneLine(tab.title))}.`);
    }
    if (action === 'show') {
      await chrome.tabs.update(tabId, { active: true });
      signal.throwIfAborted();
      await chrome.windows.update(tab.windowId, { focused: true });
      return text(`The user now sees tab ${publicId(tabId)} ${JSON.stringify(oneLine(tab.title))}.`);
    }
    if (action === 'navigate') await chrome.tabs.update(tabId, { url: args.url! });
    else if (action === 'back') await chrome.tabs.goBack(tabId);
    else if (action === 'forward') await chrome.tabs.goForward(tabId);
    else await chrome.tabs.reload(tabId);
    return loaded(tabId, signal);
  }

  checkPage(tab.url);
  if (action === 'dialogInfo') return text(dialogs.get(tabId) ?? 'No dialog observed by Arkride in this tab.');
  if (action !== 'dialog' && dialogs.has(tabId)) throw new Error(`The page shows ${dialogs.get(tabId)}. Answer it with the dialog action first.`);
  try {
    if (['check', 'uncheck', 'fill', 'focus'].includes(action)) pointed.add(tabId);
    if (action === 'frames' || args.frame?.startsWith('frame:')) return text(await crossFrameAction(tabId, args, signal));
    if (action === 'read') return text(args.frame ? await page(tabId, 'read', args.frame) : await page(tabId, 'read'));
    if (action === 'metrics') return text(JSON.stringify(await measure(tabId, pageMetrics)));
    if (action === 'vitals') return text(JSON.stringify(await measure(tabId, pageVitals)));
    if (['inspect', 'wait', 'focus', 'check', 'uncheck', 'highlight', 'scrollIntoView', 'pushState', 'fill'].includes(action)) {
      return text(await domAction(tabId, args, signal));
    }
    if (args.selector && action !== 'screenshot') {
      const ref = args.frame ? await page(tabId, 'resolveRef', args.selector, args.frame) : await page(tabId, 'resolveRef', args.selector);
      args = { ...args, ref };
    }
    return await operate(tabId, args, signal);
  } catch (error) {
    if (action === 'keyDown' || action === 'mouseDown' || action === 'mouseUp') releaseInput(tabId);
    if (!(error instanceof DialogOpened)) throw error;
    return text(`During this ${action} the page opened ${error.message}. It stands still until you answer with the dialog action.`);
  }
}

/** The actions that go through the debugger. */
async function operate(tabId: number, args: BrowserToolArgs, signal: AbortSignal): Promise<BrowserToolContent[]> {
  const { action } = args;
  let done = '';
  if (action === 'dialog') {
    const dialog = dialogs.get(tabId);
    if (!dialog) throw new Error('This tab shows no dialog that can be answered.');
    // Not through `send`, which gives up on a page with a dialog.
    await chrome.debugger.sendCommand({ tabId }, 'Page.handleJavaScriptDialog', { accept: args.accept, promptText: args.text });
    done = `${args.accept ? 'Accepted' : 'Dismissed'} ${dialog}.`;
  } else {
    // First, since the browser's debugging notice changes the viewport.
    await attach(tabId, signal);
    signal.throwIfAborted();
  }
  if (action === 'screenshot') return screenshot(tabId, args, signal);
  if (action.startsWith('webmcp')) {
    return text(await webmcpAction(tabId, args, signal, (method, params = {}) => send(tabId, method, params, method === 'WebMCP.cancelInvocation' ? undefined : signal)));
  }
  if (action.startsWith('react')) {
    return text(await reactAction(tabId, args, signal, (method, params = {}) => send(tabId, method, params, signal)));
  }
  if (
    ['pdf', 'profileStart', 'profileStop', 'traceStart', 'traceStop', 'harStart', 'harStop', 'downloads', 'waitForDownload', 'recordStart', 'recordRestart', 'recording', 'recordStop'].includes(action)
  ) {
    const capture = captures.get(tabId)!;
    return text(await capture.run(tabId, args, signal, (method, params = {}) => send(tabId, method, params, signal)));
  }
  if (['console', 'errors', 'clearConsole', 'requests', 'clearRequests'].includes(action)) {
    return text(await diagnostics(tabId, action, method => send(tabId, method, {}, signal)));
  }
  if (action === 'emulate') {
    if (args.reset) {
      await send(tabId, 'Emulation.clearDeviceMetricsOverride', {}, signal);
      return text('Restored the browser viewport.');
    }
    const { width, height } = args;
    await send(tabId, 'Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 0, mobile: false }, signal);
    return text(`Emulating a ${width} × ${height} viewport until reset or debugger detach.`);
  }
  if (action === 'keyDown' || action === 'keyUp') {
    const down = action === 'keyDown';
    await send(tabId, 'Input.dispatchKeyEvent', inputs.get(tabId)!.key(args.key!, down), signal);
    signal.throwIfAborted();
    return text(down ? 'Key held.' : 'Key released.');
  }
  if (action === 'mouseDown' || action === 'mouseUp') {
    const down = action === 'mouseDown';
    const button = args.button ?? 'left';
    const last = inputs.get(tabId)!.spot;
    const spot = await aim(tabId, args.x === undefined && !args.ref && last ? { ...args, x: last.x, y: last.y } : args, signal);
    await mouse(tabId, 'mouseMoved', spot, {}, signal);
    signal.throwIfAborted();
    if (down) await page(tabId, 'pressCursor', spot.x, spot.y);
    await mouse(tabId, down ? 'mousePressed' : 'mouseReleased', spot, { button, clickCount: 1 }, signal);
    signal.throwIfAborted();
    return text(`${button} button ${down ? 'held' : 'released'} at ${spot.x},${spot.y}.`);
  }

  switch (action) {
    case 'click':
      done = `Clicked ${(await click(tabId, args, signal)).label}.`;
      break;
    case 'drag':
      done = await drag(tabId, args, signal);
      break;
    case 'hover': {
      const spot = await aim(tabId, args, signal);
      await mouse(tabId, 'mouseMoved', spot, {}, signal);
      done = `Moved the mouse to ${spot.label}.`;
      break;
    }
    case 'type': {
      const spot = args.ref || args.x !== undefined ? await click(tabId, args, signal) : undefined;
      signal.throwIfAborted();
      if (args.ref) await page(tabId, 'selectText', args.ref);
      if (args.text) await send(tabId, 'Input.insertText', { text: args.text }, signal);
      else if (args.ref) await press(tabId, 'Backspace', signal);
      done = `Typed ${args.text!.length} characters${spot ? ` into ${spot.label}` : ''}.`;
      break;
    }
    case 'select':
      await aim(tabId, args, signal);
      signal.throwIfAborted();
      done = `${args.ref} is now ${JSON.stringify(await page(tabId, 'choose', args.ref!, args.text!))}.`;
      break;
    case 'press':
      await press(tabId, args.key!, signal);
      done = `Pressed ${oneLine(args.key) || 'Space'}.`;
      break;
    case 'scroll': {
      const spot = await aim(tabId, args, signal);
      const { deltaX = 0, deltaY = 0 } = args;
      await mouse(tabId, 'mouseWheel', spot, { deltaX, deltaY }, signal);
      done = `Scrolled by ${deltaX},${deltaY} at ${spot.label}.`;
      break;
    }
  }
  // What was pressed may lead to another page.
  const tab = await waitLoaded(tabId, 3000, signal);
  return text(`${done} Now at ${tab.pendingUrl || tab.url}${dialogNote(tabId)}`);
}
