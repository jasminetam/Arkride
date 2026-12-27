import type { BrowserToolArgs, BrowserToolContent } from '../shared/browser.ts';
import { browserActionLabel, type BrowserActivity } from '../shared/browserActivity.ts';
import { checkPage, controllable, parseArgs } from './args.ts';
import { parseKey } from './keys.ts';
import { installPage, type PageApi, type Spot } from './page.ts';
import { ToolQueue } from './queue.ts';
import { openGroupedTab } from './tabGroups.ts';
import { localId, publicId } from './tabIds.ts';

const OFF = 'Page control is off for this browser profile.';
const IDLE = 30_000;

const queue = new ToolQueue();
const listeners = new Set<() => void>();
/** Tabs this page attached the debugger to, with the timer that detaches it. */
const attached = new Map<number, number>();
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
  if (!dialogs.has(tabId) && controllable(tab.url)) {
    working.overlay = true;
    void updateOverlay(tabId, working.activity);
  }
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
  if (!on) {
    queue.clear(OFF);
    clearActivity();
    detachAll();
    for (const tabId of pointed) void page(tabId, 'removeCursor').catch(() => {}); // The tab may be gone.
    pointed.clear();
  }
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
    if (!attached.has(tabId)) return;
    clearTimeout(attached.get(tabId));
    attached.delete(tabId);
    if (reason !== 'canceled_by_user') return;
    queue.clear('The user cancelled browser debugging, which turned page control off.');
    setControl(false);
  });
  chrome.debugger.onEvent.addListener(({ tabId }, method, params) => {
    if (tabId === undefined) return;
    if (method === 'Page.javascriptDialogClosed') dialogs.delete(tabId);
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
        working.timer = self.setTimeout(() => {
          if (working?.signal === signal) clearActivity();
        }, 2000);
      }
    }
  });
}

export function cancel(id: number) {
  queue.cancel(id);
  if (working?.id === id) clearActivity();
}

/** The desktop is gone: nobody waits for the actions any more. */
export function stop() {
  queue.clear('Disconnected from Arkride desktop.');
  clearActivity();
  detachAll();
}

// The debugger

function detach(tabId: number) {
  clearTimeout(attached.get(tabId));
  attached.delete(tabId);
  dialogs.delete(tabId);
  void chrome.debugger.detach({ tabId }).catch(() => {}); // Already gone with its tab.
}

/** A dialog can only be answered through the attachment that saw it open. */
function detachIdle(tabId: number) {
  if (dialogs.has(tabId)) attached.set(tabId, self.setTimeout(detachIdle, IDLE, tabId));
  else detach(tabId);
}

function detachAll() {
  for (const tabId of attached.keys()) detach(tabId);
}

async function attach(tabId: number, signal: AbortSignal) {
  signal.throwIfAborted();
  clearTimeout(attached.get(tabId));
  let fresh = true;
  try {
    await chrome.debugger.attach({ tabId }, '1.3');
  } catch (error) {
    if (!/already attached/i.test((error as Error).message)) throw error;
    fresh = false;
  }
  attached.set(tabId, self.setTimeout(detachIdle, IDLE, tabId));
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

const mouse = (tabId: number, type: string, { x, y }: Spot, extra: object, signal?: AbortSignal) => send(tabId, 'Input.dispatchMouseEvent', { type, x, y, ...extra }, signal);

async function click(tabId: number, args: BrowserToolArgs, signal: AbortSignal) {
  const spot = await aim(tabId, args, signal);
  await mouse(tabId, 'mouseMoved', spot, {}, signal);
  const button = args.button ?? 'left';
  const buttons = { left: 1, right: 2, middle: 4 }[button];
  for (let clickCount = 1; clickCount <= (args.count ?? 1); clickCount++) {
    signal.throwIfAborted();
    await page(tabId, 'pressCursor', spot.x, spot.y);
    signal.throwIfAborted();
    try {
      await mouse(tabId, 'mousePressed', spot, { button, buttons, clickCount }, signal);
    } finally {
      await mouse(tabId, 'mouseReleased', spot, { button, buttons: 0, clickCount });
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
  try {
    await mouse(tabId, 'mousePressed', start, { button: 'left', buttons: 1, clickCount: 1 }, signal);
    const steps = Math.min(24, Math.max(2, Math.ceil(Math.hypot(x - start.x, y - start.y) / 20)));
    for (let i = 1; i <= steps; i++) {
      signal.throwIfAborted();
      const next = { x: start.x + ((x - start.x) * i) / steps, y: start.y + ((y - start.y) * i) / steps, label: '' };
      await page(tabId, 'moveCursor', next.x, next.y, true);
      signal.throwIfAborted();
      spot = next;
      await mouse(tabId, 'mouseMoved', spot, { button: 'left', buttons: 1 }, signal);
    }
  } finally {
    await mouse(tabId, 'mouseReleased', spot, { button: 'left', buttons: 0, clickCount: 1 });
  }
  return `Dragged ${start.label} to ${x},${y}.`;
}

async function press(tabId: number, input: string, signal: AbortSignal) {
  const { text: typed, commands, ...key } = parseKey(input);
  await send(tabId, 'Input.dispatchKeyEvent', { type: typed ? 'keyDown' : 'rawKeyDown', ...key, text: typed, commands }, signal);
  await send(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', ...key });
}

async function screenshot(tabId: number, signal: AbortSignal): Promise<BrowserToolContent[]> {
  const { width, height } = await page(tabId, 'viewport');
  await page(tabId, 'showCursor', false);
  let data: string;
  try {
    ({ data } = (await send(tabId, 'Page.captureScreenshot', { format: 'jpeg', quality: 90 }, signal)) as { data: string });
  } finally {
    await page(tabId, 'showCursor', true);
  }
  // Display scaling and zoom make the picture larger than the positions a click takes.
  const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), char => char.charCodeAt(0))]));
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
  const reader = new FileReader();
  const encoded = Promise.withResolvers<string>();
  reader.onload = () => encoded.resolve((reader.result as string).split(',')[1]!);
  reader.onerror = () => encoded.reject(reader.error);
  reader.readAsDataURL(blob);
  return [{ type: 'image', data: await encoded.promise, mimeType: 'image/jpeg' }];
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
  if (action !== 'dialog' && dialogs.has(tabId)) throw new Error(`The page shows ${dialogs.get(tabId)}. Answer it with the dialog action first.`);
  try {
    if (action === 'read') return text(await page(tabId, 'read'));
    return await operate(tabId, args, signal);
  } catch (error) {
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
  if (action === 'screenshot') return screenshot(tabId, signal);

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
