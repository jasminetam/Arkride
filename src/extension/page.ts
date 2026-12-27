import type { BrowserToolArgs } from '../shared/browser.ts';

export interface Spot {
  x: number;
  y: number;
  /** What is there, for the result line. */
  label: string;
}

export interface PageApi {
  read(frame?: string): string;
  resolveRef(selector: string, frame?: string): string;
  /** A null result means a wait condition is not satisfied yet. */
  dom(args: BrowserToolArgs): string | null;
  viewport(): { width: number; height: number };
  /** Scrolls the element into view; throws when a click would not reach it. */
  locate(ref: string, alignCursor?: boolean): Promise<Spot>;
  /** Focuses the field and selects its text, so that typing replaces it. */
  selectText(ref: string): void;
  /** Picks an option of a native dropdown, whose list is not part of the page. Returns what is chosen now. */
  choose(ref: string, option: string): string;
  moveCursor(x: number, y: number, instant?: boolean): Promise<void>;
  pressCursor(x: number, y: number): void;
  showCursor(shown: boolean): void;
  activity(label: string | null): void;
  removeCursor(): void;
  fieldValue(element: Element): string | undefined;
}

declare global {
  var arkridePage: PageApi | undefined;
}

/**
 * Runs in the page's isolated world through chrome.scripting, which sends this function's source alone:
 * everything it uses must be declared inside it.
 */
export function installPage() {
  if (globalThis.arkridePage) return;

  const MAX_TEXT = 20_000;
  const MAX_ELEMENTS = 300;
  const INTERACTIVE = [
    'a[href]',
    'button',
    'input:not([type=hidden])',
    'select',
    'textarea',
    'summary',
    '[contenteditable]:not([contenteditable=false])',
    ...['button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'treeitem'].map(
      role => `[role=${role}]`,
    ),
    '[onclick]',
    '[tabindex]:not([tabindex^="-"])',
  ].join();
  const INPUT_ROLES: Record<string, string> = {
    checkbox: 'checkbox',
    radio: 'radio',
    range: 'slider',
    number: 'spinbutton',
    search: 'searchbox',
    button: 'button',
    submit: 'button',
    reset: 'button',
    image: 'button',
    file: 'file',
  };
  const TAG_ROLES: Record<string, string> = { a: 'link', button: 'button', select: 'combobox', textarea: 'textbox', summary: 'button' };

  const refs = new Map<string, WeakRef<Element>>();
  const refOf = new WeakMap<Element, string>();
  let lastRef = 0;

  const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const short = (text: string | null | undefined, limit = 100) => {
    const line = (text ?? '').replace(/\s+/g, ' ').trim();
    return line.length > limit ? `${line.slice(0, limit)}…` : line;
  };
  const tagOf = (element: Element) => element.localName;
  const isEditable = (element: Element) => (element as HTMLElement).isContentEditable === true;
  const isSecret = (element: Element) => tagOf(element) === 'input' && ((element as HTMLInputElement).type === 'password' || /password/i.test(element.getAttribute('autocomplete') ?? ''));

  function visible(element: Element) {
    if (!element.checkVisibility({ checkVisibilityCSS: true })) return false;
    const { width, height } = element.getBoundingClientRect();
    return width > 0 && height > 0;
  }

  /** Every element in document order, open shadow roots included. */
  function* walk(root: ParentNode): Generator<Element> {
    for (const element of root.children) {
      if (element === layer?.host) continue;
      yield element;
      if (element.shadowRoot) yield* walk(element.shadowRoot);
      yield* walk(element);
    }
  }

  function roleOf(element: Element) {
    const tag = tagOf(element);
    return element.getAttribute('role') || (tag === 'input' ? (INPUT_ROLES[(element as HTMLInputElement).type] ?? 'textbox') : (TAG_ROLES[tag] ?? (isEditable(element) ? 'textbox' : 'clickable')));
  }

  function nameOf(element: Element) {
    const field = element as HTMLInputElement;
    const labelledBy = (element.getAttribute('aria-labelledby') ?? '')
      .split(/\s+/)
      .map(id => id && ((element.getRootNode() as Document).getElementById(id)?.textContent ?? ''))
      .join(' ');
    const isButton = tagOf(element) === 'input' && ['button', 'submit', 'reset'].includes(field.type);
    const isField = isEditable(element) || ['input', 'select', 'textarea'].includes(tagOf(element));
    return short(
      labelledBy.trim() ||
        element.getAttribute('aria-label') ||
        [...(field.labels ?? [])]
          .map(label => label.innerText)
          .join(' ')
          .trim() ||
        (isButton && field.value) ||
        (!isField && (element as HTMLElement).innerText?.trim()) ||
        element.querySelector('img[alt]')?.getAttribute('alt') ||
        element.getAttribute('alt') ||
        element.getAttribute('placeholder') ||
        element.getAttribute('title') ||
        element.getAttribute('name'),
    );
  }

  /** What a field holds; a password is only said to be there. */
  function fieldValue(element: Element) {
    const tag = tagOf(element);
    if (isSecret(element)) return (element as HTMLInputElement).value ? '(hidden)' : '';
    if (tag === 'select') return [...(element as HTMLSelectElement).selectedOptions].map(option => option.label).join(', ');
    if (tag === 'textarea') return (element as HTMLTextAreaElement).value;
    if (tag === 'input') return ['checkbox', 'radio', 'button', 'submit', 'reset', 'image'].includes((element as HTMLInputElement).type) ? undefined : (element as HTMLInputElement).value;
    return isEditable(element) ? (element as HTMLElement).innerText : undefined;
  }

  function optionsOf(element: Element, limit = 40) {
    const options = [...(element as HTMLSelectElement).options].map(option => JSON.stringify(short(option.label)));
    return `${options.slice(0, limit).join(', ')}${options.length > limit ? `, and ${options.length - limit} more` : ''}`;
  }

  function statesOf(element: Element) {
    const field = element as HTMLInputElement;
    const checkable = tagOf(element) === 'input' && (field.type === 'checkbox' || field.type === 'radio');
    const states = [];
    if (element.matches(':disabled, [aria-disabled=true]')) states.push('disabled');
    if (field.readOnly === true) states.push('readonly');
    if (checkable ? field.checked : element.getAttribute('aria-checked') === 'true') states.push('checked');
    if (element.getAttribute('aria-selected') === 'true') states.push('selected');
    if (element.getAttribute('aria-pressed') === 'true') states.push('pressed');
    const expanded = tagOf(element) === 'summary' ? String((element.parentElement as HTMLDetailsElement).open) : element.getAttribute('aria-expanded');
    if (expanded) states.push(expanded === 'true' ? 'expanded' : 'collapsed');
    if (element.matches(':focus')) states.push('focused');
    return states;
  }

  function reference(element: Element) {
    let ref = refOf.get(element);
    if (!ref) {
      ref = `e${++lastRef}`;
      refOf.set(element, ref);
      refs.set(ref, new WeakRef(element));
    }
    return ref;
  }

  function describe(element: Element) {
    const ref = reference(element);
    const value = fieldValue(element);
    const states = statesOf(element);
    const options = tagOf(element) === 'select' ? ` options=(${optionsOf(element)})` : '';
    return `${ref} ${roleOf(element)} ${JSON.stringify(nameOf(element))}${value === undefined ? '' : ` value=${JSON.stringify(short(value, 200))}`}${options}${states.length ? ` [${states.join(', ')}]` : ''}`;
  }

  function pageDocument(frame?: string) {
    if (!frame) return document;
    const frames = [...document.querySelectorAll('iframe')];
    let match = frames.find(item => item.name === frame || item.src === frame);
    if (!match) {
      try {
        match = frames.find(item => item.matches(frame));
      } catch {
        // A URL fragment need not be a valid selector.
      }
      match ??= frames.find(item => item.src.includes(frame));
    }
    if (!match) throw new Error('Frame not found. Use frames to list the page frames.');
    if (!match.contentDocument) throw new Error('The frame is cross-origin. Use a screenshot and viewport coordinates.');
    return match.contentDocument;
  }

  function resolveRef(selector: string, frame?: string) {
    const element = pageDocument(frame).querySelector(selector);
    if (!element || element === layer?.host) throw new Error('No element matches the selector.');
    return reference(element);
  }

  function read(frame?: string) {
    const doc = pageDocument(frame);
    const view = doc.defaultView!;
    const texts = [doc.body?.innerText ?? ''];
    const elements: string[] = [];
    const frames: string[] = [];
    let found = 0;
    for (const element of walk(doc)) {
      // innerText leaves shadow trees out.
      for (const child of element.shadowRoot?.children ?? []) {
        if ('innerText' in child && !['style', 'script', 'template'].includes(tagOf(child)) && child.checkVisibility()) texts.push((child as HTMLElement).innerText);
      }
      if (tagOf(element) === 'iframe') {
        if (visible(element)) frames.push(short(element.getAttribute('title') || element.getAttribute('name') || (element as HTMLIFrameElement).src || 'unnamed', 200));
      } else if (element.matches(INTERACTIVE) && visible(element) && ++found <= MAX_ELEMENTS) {
        elements.push(describe(element));
      }
    }
    const text = texts
      .filter(part => part.trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
    return [
      `Title: ${short(doc.title, 300)}`,
      `URL: ${doc.URL}`,
      `Viewport: ${view.innerWidth}x${view.innerHeight}, scrolled to ${Math.round(view.scrollY)} of ${Math.max(0, doc.documentElement.scrollHeight - view.innerHeight)}`,
      '',
      'Text:',
      text.slice(0, MAX_TEXT),
      ...(text.length > MAX_TEXT ? [`(cut: ${MAX_TEXT} of ${text.length} characters shown)`] : []),
      '',
      'Elements:',
      ...(elements.length ? elements : ['(none)']),
      ...(found > MAX_ELEMENTS ? [`(cut: ${MAX_ELEMENTS} of ${found} elements shown)`] : []),
      ...(frames.length ? ['', 'Frames, whose content is not included; take a screenshot and use x and y in them:', ...frames.map(frame => `- ${frame}`)] : []),
    ].join('\n');
  }

  function referenced(ref: string) {
    const element = refs.get(ref)?.deref();
    if (!element?.isConnected) return;
    const doc = element.ownerDocument;
    if (doc === document || doc.defaultView?.frameElement?.isConnected) return element;
  }

  function find(ref: string) {
    const element = referenced(ref);
    if (!element) throw new Error(`${ref} is no longer on the page. Read it again.`);
    return element;
  }

  /** What a click at the position reaches, shadow roots included. The cursor lets clicks through, so it is never that. */
  function hitAt(x: number, y: number, doc = document) {
    let hit = doc.elementFromPoint(x, y);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return hit;
  }

  function isInside(node: Node | null, containers: Element[]) {
    while (node) {
      if (containers.includes(node as Element)) return true;
      node = (node as Element).assignedSlot ?? node.parentNode ?? (node as ShadowRoot).host ?? null;
    }
    return false;
  }

  /** Hit tests use frame-local coordinates; the visible cursor and mouse use the outer viewport. */
  function center(element: Element, box: DOMRect | null) {
    const view = element.ownerDocument.defaultView!;
    const frame = view.frameElement as HTMLIFrameElement | null;
    const bounds = frame?.getBoundingClientRect();
    const scaleX = frame && bounds ? bounds.width / frame.offsetWidth : 1;
    const scaleY = frame && bounds ? bounds.height / frame.offsetHeight : 1;
    const dx = frame && bounds ? bounds.left + frame.clientLeft * scaleX : 0;
    const dy = frame && bounds ? bounds.top + frame.clientTop * scaleY : 0;
    const left = Math.max(0, box?.left ?? 0, -dx / scaleX);
    const right = Math.min(view.innerWidth, box?.right ?? 0, (innerWidth - dx) / scaleX);
    const top = Math.max(0, box?.top ?? 0, -dy / scaleY);
    const bottom = Math.min(view.innerHeight, box?.bottom ?? 0, (innerHeight - dy) / scaleY);
    if (!(left < right && top < bottom)) throw new Error('The target cannot be scrolled into view.');
    const localX = (left + right) / 2;
    const localY = (top + bottom) / 2;
    return { x: dx + localX * scaleX, y: dy + localY * scaleY, localX, localY, frame };
  }

  async function locate(ref: string, alignCursor = false): Promise<Spot> {
    const aimed = alignCursor ? position : undefined;
    const element = find(ref);
    const label = `${ref} ${roleOf(element)} ${JSON.stringify(nameOf(element))}`;
    if (!visible(element)) throw new Error(`${label} is hidden`);
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    await sleep(50);
    if (referenced(ref) !== element) throw new Error(`${ref} is no longer on the page. Read it again.`);
    // A link over two lines has a box for each; the box around both has gaps.
    const box = [...element.getClientRects()].reduce<DOMRect | null>((best, rect) => (best && best.width * best.height >= rect.width * rect.height ? best : rect), null);
    const { x, y, localX, localY, frame } = center(element, box);
    avoidActivity(x, y);
    if (frame && hitAt(x, y) !== frame) throw new Error('The frame is covered or outside the viewport.');
    const hit = hitAt(localX, localY, element.ownerDocument);
    if (!isInside(hit, [element, ...((element as HTMLInputElement).labels ?? [])])) {
      const cover = hit ? `<${tagOf(hit)}${hit.id ? ` id="${short(hit.id, 60)}"` : ''}> ${JSON.stringify(nameOf(hit))}` : 'something outside the page';
      throw new Error(`${label} is covered by ${cover}`);
    }
    // The target can move during the glide. Never revive a stopped or superseded cursor.
    if (aimed && aimed === position && (aimed.x !== x || aimed.y !== y)) positionCursor(x, y);
    return { x, y, label };
  }

  function selectText(ref: string) {
    const isText = (element: Element | null) => !!element && (isEditable(element) || tagOf(element) === 'textarea' || (tagOf(element) === 'input' && fieldValue(element) !== undefined));
    let element: Element | null = find(ref);
    if (!isText(element)) {
      // The click may have moved the focus into the field this element stands for.
      element = element.ownerDocument.activeElement;
      while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
      if (!isText(element)) throw new Error(`${ref} is not a text field`);
    }
    const field = element as HTMLInputElement;
    if (field.disabled || field.readOnly) throw new Error(`${ref} cannot be edited`);
    field.focus();
    if (isEditable(field)) field.ownerDocument.getSelection()?.selectAllChildren(field);
    else field.select();
  }

  function choose(ref: string, wanted: string) {
    const element = find(ref) as HTMLSelectElement;
    if (tagOf(element) !== 'select') throw new Error(`${ref} is not a native dropdown. Click it, read the page again and click the option.`);
    const options = [...element.options];
    const option = options.find(entry => short(entry.label) === short(wanted)) ?? options.find(entry => entry.value === wanted);
    if (!option) throw new Error(`${ref} has no option ${JSON.stringify(wanted)}. It has: ${optionsOf(element, 200)}`);
    if (element.matches(':disabled') || option.matches(':disabled')) throw new Error(`${ref} cannot be set to ${JSON.stringify(wanted)}: it is disabled`);
    if (position) pressCursor(position.x, position.y);
    element.focus({ preventScroll: true });
    if (element.multiple || !option.selected) {
      option.selected = !option.selected;
      for (const type of ['input', 'change']) element.dispatchEvent(new Event(type, { bubbles: true }));
    }
    return fieldValue(element)!;
  }

  function markdown(root: Element) {
    let result = '';
    function visit(node: Node) {
      if (result.length >= MAX_TEXT) return;
      if (node.nodeType === Node.TEXT_NODE) {
        result += (node.nodeValue ?? '').slice(0, MAX_TEXT).replace(/\s+/g, ' ');
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as HTMLElement;
      const tag = tagOf(element);
      if (element.hidden || ['script', 'style', 'template', 'noscript'].includes(tag) || isSecret(element)) return;
      const heading = /^h[1-6]$/.test(tag);
      const block = heading || ['li', 'p', 'div', 'br', 'section', 'tr', 'article', 'blockquote'].includes(tag);
      if (block) result += '\n';
      if (heading) result += `${'#'.repeat(Number(tag[1]))} `;
      if (tag === 'li') result += '- ';
      const link = tag === 'a' && (element as HTMLAnchorElement).href;
      if (link) result += '[';
      for (let child = node.firstChild; child && result.length < MAX_TEXT; child = child.nextSibling) visit(child);
      if (link) result += `](${link.slice(0, MAX_TEXT)})`;
      if (block) result += '\n';
    }
    visit(root);
    return result.trim().replace(/\n{3,}/g, '\n\n');
  }

  function checked(element: Element) {
    return element.matches(':checked, [aria-checked=true]');
  }

  function inspect(element: HTMLElement, { field, name }: BrowserToolArgs): string {
    switch (field) {
      case 'html': {
        const copy = element.cloneNode(true) as HTMLElement;
        if (copy.matches('script, style, template, iframe[srcdoc]')) return '';
        for (const node of copy.querySelectorAll('script, style, template, iframe[srcdoc]')) node.remove();
        if (isSecret(copy)) copy.removeAttribute('value');
        for (const input of copy.querySelectorAll('input')) if (isSecret(input)) input.removeAttribute('value');
        return copy.outerHTML;
      }
      case 'markdown':
        return markdown(element);
      case 'value':
        return fieldValue(element) ?? '';
      case 'attr':
        if (name!.toLowerCase() === 'srcdoc' || (isSecret(element) && name!.toLowerCase() === 'value')) return '(hidden)';
        return element.getAttribute(name!) ?? '';
      case 'box':
        return JSON.stringify(element.getBoundingClientRect());
      case 'styles': {
        const style = element.ownerDocument.defaultView!.getComputedStyle(element);
        const values: Record<string, string> = {};
        let remaining = MAX_TEXT - 2;
        for (const key of style) {
          const value = style.getPropertyValue(key);
          remaining -= JSON.stringify(key).length + JSON.stringify(value).length + 2;
          if (remaining < 0) break;
          values[key] = value;
        }
        return JSON.stringify(values);
      }
      case 'visible':
        return String(visible(element));
      case 'enabled':
        return String(!element.matches(':disabled, [aria-disabled=true]'));
      case 'checked':
        return String(checked(element));
      case 'aria':
        return JSON.stringify({ role: roleOf(element), name: nameOf(element), states: statesOf(element) });
      default:
        return element.innerText ?? element.textContent ?? '';
    }
  }

  function fill(element: HTMLElement, value: string) {
    if (element.matches(':disabled, [aria-disabled=true], [readonly]')) throw new Error('The field cannot be edited.');
    const field = element as HTMLInputElement;
    const editable = isEditable(element);
    if (!editable && tagOf(field) !== 'textarea' && (tagOf(field) !== 'input' || ['hidden', 'file', 'checkbox', 'radio', 'button', 'submit', 'reset', 'image'].includes(field.type))) {
      throw new Error('The target is not an editable field.');
    }
    element.focus({ preventScroll: true });
    if (editable) element.innerText = value;
    else {
      const previous = field.value;
      field.value = value;
      if (field.value !== value.replace(/\r\n?/g, '\n')) {
        field.value = previous;
        throw new Error('The field did not accept the requested value.');
      }
    }
    element.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return 'Filled the field.';
  }

  function dom(args: BrowserToolArgs) {
    const { action, ref, selector, frame, text, url, state = 'visible' } = args;
    const doc = pageDocument(frame);
    if (action === 'frames') {
      const frames: string[] = [];
      let remaining = MAX_TEXT - 2;
      for (const item of doc.querySelectorAll('iframe')) {
        const row = JSON.stringify({ name: short(item.name), title: short(item.title), url: short(item.src, 500), accessible: !!item.contentDocument });
        remaining -= row.length + 1;
        if (remaining < 0 || frames.length >= MAX_ELEMENTS) break;
        frames.push(row);
      }
      return `[${frames.join(',')}]`;
    }
    if (action === 'pushState') {
      const next = new URL(url!, doc.URL);
      if (!['http:', 'https:'].includes(next.protocol) || next.origin !== doc.location.origin) throw new Error('pushState requires a same-origin web address.');
      const history = doc.defaultView!.history;
      history.pushState(history.state, '', next.href);
      return 'Updated the history URL.';
    }
    if (action === 'wait' && url !== undefined) return doc.URL.includes(url) ? 'URL matched.' : null;
    if (action === 'wait' && text !== undefined) return doc.body?.innerText.includes(text) ? 'Text appeared.' : null;

    const target = ref ? referenced(ref) : selector ? doc.querySelector(selector) : doc.body;
    const element = target?.isConnected && target !== layer?.host && (!frame || target.ownerDocument === doc) ? (target as HTMLElement) : null;
    if (action === 'wait') {
      const matches = state === 'attached' || state === 'detached' ? !!element : !!element && visible(element);
      return matches === (state === 'attached' || state === 'visible') ? `Target is ${state}.` : null;
    }
    if (action === 'inspect') {
      if (args.field === 'count') {
        if (!selector) return element ? '1' : '0';
        const nodes = doc.querySelectorAll(selector);
        return String(nodes.length - (layer?.host.ownerDocument === doc && layer.host.matches(selector) ? 1 : 0));
      }
      if (!element && args.field === 'visible') return 'false';
      if (element) return inspect(element, args).slice(0, MAX_TEXT);
    }
    if (!element) throw new Error('No matching target. Read the page again.');
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    if (action === 'scrollIntoView') return 'Scrolled the target into view.';
    if (!visible(element)) throw new Error('The target is hidden.');
    if (action === 'highlight') {
      element.animate({ outline: ['3px solid #a78bfa', '3px solid #a78bfa', '3px solid transparent'], outlineOffset: '3px' }, 2000);
      return 'Highlighted the target.';
    }
    const { x, y } = center(element, element.getBoundingClientRect());
    pressCursor(x, y);
    if (action === 'fill') return fill(element, text!);
    if (action === 'focus') {
      element.focus({ preventScroll: true });
      if (!element.matches(':focus, :focus-within')) throw new Error('The target could not be focused.');
      return 'Focused the target.';
    }
    if (action === 'check' || action === 'uncheck') {
      if (!element.matches('input[type=checkbox], input[type=radio], [role=checkbox], [role=radio], [role=switch]')) throw new Error('The target is not checkable.');
      const desired = action === 'check';
      if (checked(element) !== desired) {
        if (element.matches(':disabled, [aria-disabled=true]')) throw new Error('The target is disabled.');
        if (!desired && element.matches('input[type=radio], [role=radio]')) throw new Error('Choose another radio button instead.');
        element.click();
        if (checked(element) !== desired) throw new Error('The target did not change its checked state.');
      }
      return desired ? 'Checked the target.' : 'Unchecked the target.';
    }
    throw new Error('Unsupported DOM action.');
  }

  let layer: { host: HTMLElement; surface: HTMLElement } | undefined;

  function mountLayer() {
    if (!layer) {
      const host = document.createElement('div');
      host.style.cssText = 'all: initial !important; display: contents !important; pointer-events: none !important;';
      const surface = document.createElement('div');
      surface.popover = 'manual';
      surface.style.cssText = 'all: initial; position: fixed; inset: 0; pointer-events: none; direction: ltr; overflow: hidden;';
      host.attachShadow({ mode: 'closed' }).append(surface);
      layer = { host, surface };
      document.addEventListener('toggle', dialogChanged, true);
    }
    // A modal paints above every z-index and makes controls outside it inert.
    const { host, surface } = layer;
    let focused = document.activeElement;
    while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement;
    const parent = focused?.closest('dialog:modal') ?? document.querySelector('dialog:modal') ?? document.documentElement;
    if (host.parentElement !== parent) parent.append(host);
    if (!surface.matches(':popover-open')) surface.showPopover();
    surface.style.display = shown ? 'block' : 'none';
    return surface;
  }

  function dialogChanged(event: Event) {
    if (event.target instanceof HTMLDialogElement) mountLayer();
  }

  function releaseLayer() {
    if (overlay || cursor) return;
    document.removeEventListener('toggle', dialogChanged, true);
    layer?.host.remove();
    layer = undefined;
  }

  let overlay: { host: HTMLElement; bar: HTMLElement; action: HTMLElement } | undefined;
  let expiry: number | undefined;
  let shown = true;

  function drawActivity(surface: HTMLElement) {
    const host = document.createElement('div');
    host.style.cssText = 'position: absolute; inset: 0;';
    const root = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { border: 3px solid !important; border-image: linear-gradient(125deg,#83eafa,#b9a4ff 50%,#ffadd5) 1 !important; }
      section {
        position: absolute; top: 9px; left: 50%; transform: translateX(-50%);
        display: flex; align-items: center; gap: 8px; width: max-content; max-width: calc(100% - 16px);
        box-sizing: border-box; padding: 6px 7px 6px 15px; border: 1px solid #47474f; border-radius: 14px;
        background: #1b1b20; color: #fafafa; box-shadow: 0 4px 18px #0003;
        font: 500 13px/18px system-ui, sans-serif; white-space: nowrap; user-select: none;
      }
      section.bottom { top: auto; bottom: 9px; }
      section::before { content: ""; flex: none; width: 9px; height: 9px; border-radius: 50%; background: linear-gradient(125deg,#83eafa,#b9a4ff,#ffadd5); }
      div, span { overflow: hidden; text-overflow: ellipsis; }
      div { display: flex; gap: 8px; margin-right: 6px; }
      strong { font-weight: 600; }
      span { color: #d3d3dd; }
      span::before { content: "·"; margin-right: 8px; }
      button {
        pointer-events: auto; cursor: pointer; border: 0; border-radius: 8px; padding: 6px 11px;
        font: 600 12px/18px system-ui, sans-serif; background: #35353e; color: white;
      }
      button:last-child { background: #c3293a; }
      button:last-child::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; background: currentColor; border-radius: 1px; }
      button:hover { filter: brightness(1.18); }
      @media (max-width: 520px) {
        div { display: block; margin: 0; }
        span { display: block; font-size: 12px; }
        span::before { content: none; }
        section { padding-left: 9px; gap: 6px; }
        button { padding-inline: 7px; }
      }
      @media (max-width: 340px) { section::before { content: none; } strong { display: none; } }
      @media (max-height: 126px) { section { display: none; } }
    `);
    root.adoptedStyleSheets = [sheet];
    const bar = document.createElement('section');
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    const title = document.createElement('strong');
    title.textContent = 'Arkride is working';
    const action = document.createElement('span');
    status.append(title, action);
    bar.append(status);
    for (const command of ['open', 'stop']) {
      const button = document.createElement('button');
      button.textContent = command === 'open' ? 'Open Arkride' : 'Stop';
      // Keep the page's Tab order intact while the agent navigates fields.
      button.tabIndex = -1;
      button.onmousedown = event => event.preventDefault();
      button.onclick = event => {
        event.stopPropagation();
        if (event.isTrusted) void chrome.runtime.sendMessage({ arkrideActivity: command });
      };
      bar.append(button);
    }
    root.append(bar);
    surface.prepend(host);
    return { host, bar, action };
  }

  const clearActivity = () => activity(null);

  function activity(label: string | null) {
    clearTimeout(expiry);
    if (label === null) {
      window.removeEventListener('pagehide', clearActivity);
      overlay?.host.remove();
      overlay = undefined;
      releaseLayer();
      return;
    }
    const surface = mountLayer();
    overlay ??= drawActivity(surface);
    overlay.action.textContent = label;
    if (shown && position) avoidActivity(position.x, position.y);
    // A disconnected service worker may never send the clear message.
    window.addEventListener('pagehide', clearActivity);
    expiry = window.setTimeout(clearActivity, 30_000);
  }

  function avoidActivity(x: number, y: number) {
    if (!overlay) return;
    const { left, right, top, bottom } = overlay.bar.getBoundingClientRect();
    if (x >= left - 1 && x <= right + 1 && y >= top - 1 && y <= bottom + 1) overlay.bar.classList.toggle('bottom');
  }

  function showCursor(visible: boolean) {
    shown = visible;
    if (layer) mountLayer();
    if (visible && position) avoidActivity(position.x, position.y);
  }

  // The visible cursor

  let cursor: { host: HTMLElement; arrow: SVGElement; path: SVGElement; ring: HTMLElement } | undefined;
  let position: { x: number; y: number } | undefined;
  let fade: number | undefined;
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const place = ({ x, y }: { x: number; y: number }) => `translate(${x}px, ${y}px)`;

  /** Styled through properties alone: the page's CSP and Trusted Types may forbid style elements and markup. */
  function drawCursor(surface: HTMLElement) {
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position: absolute; inset: 0;';
    const ring = document.createElement('div');
    ring.style.cssText =
      'position: absolute; left: -23px; top: -23px; width: 46px; height: 46px; box-sizing: border-box; border: 3px solid #a78bfa; border-radius: 50%; background: #a78bfa55; box-shadow: 0 0 0 2px white, 0 1px 7px #23174499; opacity: 0;';
    const svg = 'http://www.w3.org/2000/svg';
    const arrow = document.createElementNS(svg, 'svg');
    arrow.setAttribute('viewBox', '0 0 24 24');
    arrow.style.cssText = 'position: absolute; left: 0; top: 0; width: 32px; height: 32px; transform-origin: 0 0; overflow: visible; filter: drop-shadow(0 1px 2px #140b36cc);';
    const path = document.createElementNS(svg, 'path');
    path.setAttribute('d', 'M0 0l0 17 4.6-4.3 3 6.8 3.2-1.4-3-6.6 6.2-.3z');
    path.setAttribute('fill', '#a78bfa');
    path.setAttribute('stroke', 'white');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-linejoin', 'round');
    arrow.append(path);
    host.append(ring, arrow);
    surface.append(host);
    return { host, arrow, path, ring };
  }

  function removeCursor() {
    clearTimeout(fade);
    window.removeEventListener('pagehide', removeCursor);
    position = undefined;
    cursor?.host.remove();
    cursor = undefined;
    releaseLayer();
  }

  function fadeLater() {
    clearTimeout(fade);
    fade = window.setTimeout(() => {
      if (!cursor || still()) return removeCursor();
      cursor.host.animate({ opacity: [1, 0] }, { duration: 300, fill: 'forwards' });
      fade = window.setTimeout(removeCursor, 300);
    }, 3000);
  }

  function positionCursor(x: number, y: number) {
    const surface = mountLayer();
    if (!cursor) {
      cursor = drawCursor(surface);
      window.addEventListener('pagehide', removeCursor);
    }
    if (shown) avoidActivity(x, y);
    position = { x, y };
    const { host, arrow, path, ring } = cursor;
    for (const element of [host, arrow, ring]) {
      for (const animation of element.getAnimations()) animation.cancel();
    }
    // Flip around the tip at viewport edges without moving the click or its ring.
    path.setAttribute('transform', `scale(${x + 24 > innerWidth ? -1 : 1} ${y + 32 > innerHeight ? -1 : 1})`);
    arrow.style.transform = place(position);
    ring.style.transform = arrow.style.transform;
    fadeLater();
    return cursor;
  }

  async function moveCursor(x: number, y: number, instant = false) {
    const from = position ?? { x: innerWidth / 2, y: innerHeight / 2 };
    const { arrow } = positionCursor(x, y);
    // The timer covers a background tab, where animations stand still.
    if (!instant && !still()) await Promise.race([arrow.animate({ transform: [place(from), arrow.style.transform] }, { duration: 350, easing: 'cubic-bezier(.3, 0, .2, 1)' }).finished, sleep(500)]);
  }

  function pressCursor(x: number, y: number) {
    const { arrow, ring } = positionCursor(x, y);
    if (still()) {
      ring.animate({ opacity: [1, 1, 0] }, 500);
      return;
    }
    const at = arrow.style.transform;
    arrow.animate({ transform: [at, `${at} scale(.74)`, at], easing: 'ease-in-out' }, 200);
    ring.animate({ opacity: [1, 0.9, 0], transform: [`${at} scale(.4)`, `${at} scale(1.4)`] }, { duration: 500, easing: 'ease-out' });
  }

  globalThis.arkridePage = {
    read,
    resolveRef,
    dom,
    viewport: () => ({ width: innerWidth, height: innerHeight }),
    locate,
    selectText,
    choose,
    moveCursor,
    pressCursor,
    showCursor,
    activity,
    removeCursor,
    fieldValue,
  };
}
