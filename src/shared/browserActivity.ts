import type { BrowserAction, BrowserToolArgs } from './browser.ts';

export interface BrowserActivity {
  /** Public tab id, just like BrowserTab.id. */
  tabId?: number;
  label: string;
}

const labels: Record<BrowserAction, [string, string]> = {
  list: ['Listing tabs', 'Listed tabs'],
  read: ['Reading the page', 'Read the page'],
  screenshot: ['Taking a screenshot', 'Took a screenshot'],
  click: ['Clicking', 'Clicked'],
  hover: ['Hovering', 'Hovered'],
  drag: ['Dragging', 'Dragged'],
  type: ['Typing', 'Typed'],
  select: ['Selecting an option', 'Selected an option'],
  press: ['Pressing a key', 'Pressed a key'],
  scroll: ['Scrolling', 'Scrolled'],
  dialog: ['Answering a dialog', 'Answered a dialog'],
  navigate: ['Navigating', 'Navigated'],
  open: ['Opening a tab', 'Opened a tab'],
  back: ['Going back', 'Went back'],
  forward: ['Going forward', 'Went forward'],
  reload: ['Reloading the page', 'Reloaded the page'],
  show: ['Showing a tab', 'Showed a tab'],
  close: ['Closing a tab', 'Closed a tab'],
};

/** A located spot uses `e12 button "Save"`. Keep only its accessible name, never the role or ref. */
function targetName(target: string) {
  if (/^e\d+\s/.test(target)) {
    const quoted = /^e\d+\s+[\w-]+\s+(".*")$/.exec(target)?.[1];
    if (!quoted) return '';
    try {
      target = JSON.parse(quoted);
    } catch {
      return '';
    }
  }
  const name = target.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  if (/(?:[a-z][\w+.-]*:|\/\/)\S/i.test(name)) return '';
  return name.length > 64 ? `${name.slice(0, 63).toWellFormed()}…` : name;
}

/** Never interpolate tool arguments: even keys, options and addresses can contain secrets. */
export function browserActionLabel({ action }: BrowserToolArgs, target?: string, done = false): string {
  const label = labels[action][done ? 1 : 0];
  if (!target || (action !== 'click' && action !== 'hover' && action !== 'drag')) return label;
  const name = targetName(target);
  return name ? `${label}${action === 'hover' ? ' over' : ''} “${name}”` : label;
}
