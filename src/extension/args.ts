import { BROWSER_ACTIONS, INSPECT_FIELDS, WAIT_STATES, type BrowserAction, type BrowserToolArgs } from '../shared/browser.ts';

const POINTED: readonly BrowserAction[] = ['click', 'hover', 'drag', 'type', 'scroll'];
const TARGETED: readonly BrowserAction[] = ['select', 'focus', 'check', 'uncheck', 'highlight', 'scrollIntoView', 'fill'];

function nonempty(value: unknown, key: string) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${key} must be a nonempty string`);
  return value;
}

function integer(value: unknown, key: string, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${key} must be an integer from ${min} to ${max}`);
  return value;
}
const coordinate = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The address when it is a web page; nothing else may be opened. */
export function webUrl(value: string) {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') throw new Error('url must be a full http:// or https:// address');
  return url.href;
}

/** False for pages Chrome and Edge keep extensions out of. */
export function controllable(address: string | undefined) {
  const url = address && URL.canParse(address) ? new URL(address) : undefined;
  const store =
    url &&
    (url.hostname === 'chromewebstore.google.com' ||
      (url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore')) ||
      (url.hostname === 'microsoftedge.microsoft.com' && url.pathname.startsWith('/addons')));
  return !!url && !store && ['http:', 'https:', 'file:'].includes(url.protocol);
}

export function checkPage(address: string | undefined) {
  if (!controllable(address)) throw new Error(`The browser does not let extensions control this page (${address || 'no address'}). Use list and pass another tabId.`);
}

/** Checks what the model sent; the fields an action does not use are dropped. */
export function parseArgs(input: unknown): BrowserToolArgs {
  if (typeof input !== 'object' || !input) throw new Error('Invalid browser arguments');
  const data = input as Record<string, unknown>;
  const { action, tabId, ref, selector, frame, x, y, toX, toY, button, count, text, key, url, deltaX, deltaY, accept } = data;
  if (!BROWSER_ACTIONS.includes(action as BrowserAction)) throw new Error(`action must be one of ${BROWSER_ACTIONS.join(', ')}`);
  const args: BrowserToolArgs = { action: action as BrowserAction };
  if (tabId != null) {
    if (!Number.isSafeInteger(tabId) || (tabId as number) < 0) throw new Error('tabId must be a tab id from list');
    args.tabId = tabId as number;
  }
  const pointed = POINTED.includes(args.action);
  const targeted = TARGETED.includes(args.action);
  const mouse = action === 'mouseDown' || action === 'mouseUp';
  if (pointed || targeted || action === 'inspect' || action === 'wait') {
    if (ref != null) {
      if (typeof ref !== 'string' || !/^e[1-9]\d{0,8}$/.test(ref)) throw new Error('ref must be one from read, such as e12');
      if (selector != null) throw new Error('Give either ref or selector, not both');
      args.ref = ref;
    } else if (selector != null) args.selector = nonempty(selector, 'selector');
    else if (targeted) throw new Error(`${action} needs ref or selector`);
  }
  if (typeof frame === 'string' && frame.startsWith('frame:')) {
    if (!/^frame:[1-9]\d*$/.test(frame) || !Number.isSafeInteger(Number(frame.slice(6)))) throw new Error('Use a frame:<id> from frames');
    if (!(targeted && action !== 'select') && action !== 'read' && action !== 'inspect' && action !== 'wait') throw new Error(`${action} cannot target a frame ID`);
    args.frame = frame;
  } else if (frame != null && (pointed || targeted || action === 'read' || action === 'inspect' || action === 'wait')) {
    if ((pointed || action === 'select') && !args.selector) throw new Error('Use frame with selector, or a ref alone');
    args.frame = nonempty(frame, 'frame');
  }
  if (pointed || mouse) {
    if (x != null || y != null) {
      if (args.ref || args.selector) throw new Error('Give either ref, selector or x and y');
      if (!coordinate(x) || !coordinate(y)) throw new Error('x and y must both be positions in the viewport');
      args.x = x;
      args.y = y;
    } else if (!args.ref && !args.selector && (action === 'click' || action === 'hover' || action === 'drag')) {
      throw new Error(`${action} needs ref, selector or x and y`);
    }
  }
  if ((action === 'wait' || action === 'waitForDownload') && data.timeout != null) args.timeout = integer(data.timeout, 'timeout', 1, 15000);
  switch (args.action) {
    case 'reactInspect':
      args.nodeId = integer(data.nodeId, 'nodeId', 1, Number.MAX_SAFE_INTEGER);
      break;
    case 'webmcpInvoke':
      if (data.confirm !== true) throw new Error('webmcpInvoke requires explicit user permission and confirm: true');
      args.name = nonempty(data.name, 'name');
      if (!data.arguments || typeof data.arguments !== 'object' || Array.isArray(data.arguments)) throw new Error('arguments must be a JSON object');
      args.arguments = data.arguments as Record<string, unknown>;
      args.confirm = true;
      break;
    case 'inspect': {
      const field = INSPECT_FIELDS.find(item => item === (data.field ?? 'text'));
      if (!field) throw new Error(`field must be one of ${INSPECT_FIELDS.join(', ')}`);
      args.field = field;
      if (field === 'attr') args.name = nonempty(data.name, 'name');
      break;
    }
    case 'wait': {
      const target = args.ref || args.selector;
      if (Number(!!target) + Number(text != null) + Number(url != null) !== 1) throw new Error('wait needs exactly one target, text or url');
      if (target) {
        args.state = WAIT_STATES.find(item => item === (data.state ?? 'visible'));
        if (!args.state) throw new Error(`state must be one of ${WAIT_STATES.join(', ')}`);
      } else if (data.state != null) throw new Error('state requires a target');
      else if (text != null) args.text = nonempty(text, 'text');
      else args.url = nonempty(url, 'url');
      break;
    }
    case 'screenshot':
      if (frame != null) throw new Error('screenshot only supports the top frame');
      if (data.fullPage != null) {
        if (typeof data.fullPage !== 'boolean') throw new Error('fullPage must be a boolean');
        args.fullPage = data.fullPage;
      }
      if (selector != null) {
        if (args.fullPage) throw new Error('Choose selector or fullPage');
        args.selector = nonempty(selector, 'selector');
      }
      if (data.format != null) {
        if (data.format !== 'png' && data.format !== 'jpeg') throw new Error('format must be png or jpeg');
        args.format = data.format;
      }
      if (data.quality != null) {
        if (args.format !== 'jpeg') throw new Error('quality requires jpeg');
        args.quality = integer(data.quality, 'quality', 0, 100);
      }
      break;
    case 'emulate':
      if (data.reset === true) {
        if (data.width != null || data.height != null) throw new Error('Choose reset or dimensions');
        args.reset = true;
      } else {
        if (data.reset != null && data.reset !== false) throw new Error('reset must be a boolean');
        args.width = integer(data.width, 'width', 1, 10000);
        args.height = integer(data.height, 'height', 1, 10000);
      }
      break;
    case 'pushState': {
      const address = nonempty(url, 'url');
      const resolved = new URL(address, 'https://example.invalid/');
      if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') throw new Error('pushState needs a same-origin web url');
      args.url = address;
      break;
    }
    case 'mouseDown':
    case 'mouseUp':
    case 'click':
      if (button != null) {
        if (button !== 'left' && button !== 'right' && button !== 'middle') throw new Error('button must be left, right or middle');
        args.button = button;
      }
      if (action === 'click' && count != null) {
        if (count !== 1 && count !== 2 && count !== 3) throw new Error('count must be 1, 2 or 3');
        args.count = count;
      }
      break;
    case 'drag':
      if (!coordinate(toX) || !coordinate(toY)) throw new Error('drag needs toX and toY in the viewport');
      args.toX = toX;
      args.toY = toY;
      break;
    case 'type':
    case 'fill':
    case 'select':
      if (typeof text !== 'string') throw new Error(`${action} needs text`);
      args.text = text;
      break;
    case 'dialog':
      if (typeof accept !== 'boolean') throw new Error('dialog needs accept: true for OK, false for Cancel');
      args.accept = accept;
      if (typeof text === 'string') args.text = text;
      break;
    case 'show':
    case 'close':
      // Never the tab the user happens to look at.
      if (args.tabId === undefined) throw new Error(`${args.action} needs tabId`);
      break;
    case 'keyDown':
    case 'keyUp':
    case 'press':
      if (typeof key !== 'string' || !key) throw new Error(`${action} needs key`);
      args.key = key;
      break;
    case 'scroll':
      if ((deltaX != null && !Number.isFinite(deltaX)) || (deltaY != null && !Number.isFinite(deltaY)) || (!deltaX && !deltaY)) throw new Error('scroll needs a nonzero deltaX or deltaY');
      if (deltaX != null) args.deltaX = deltaX as number;
      if (deltaY != null) args.deltaY = deltaY as number;
      break;
    case 'navigate':
    case 'open':
      if (typeof url !== 'string') throw new Error(`${args.action} needs url`);
      args.url = webUrl(url);
      break;
  }
  return args;
}
