import type { BrowserAction, BrowserToolArgs } from './browser.ts';

export interface BrowserActivity {
  /** Public tab id, just like BrowserTab.id. */
  tabId?: number;
  label: string;
}

const labels: Record<BrowserAction, [string, string]> = {
  list: ['Listing tabs', 'Listed tabs'],
  read: ['Reading the page', 'Read the page'],
  inspect: ['Inspecting the page', 'Inspected the page'],
  wait: ['Waiting for the page', 'Finished waiting'],
  frames: ['Listing frames', 'Listed frames'],
  focus: ['Focusing an element', 'Focused an element'],
  check: ['Checking a box', 'Checked a box'],
  uncheck: ['Unchecking a box', 'Unchecked a box'],
  highlight: ['Highlighting an element', 'Highlighted an element'],
  scrollIntoView: ['Scrolling to an element', 'Scrolled to an element'],
  fill: ['Filling a field', 'Filled a field'],
  pushState: ['Updating page history', 'Updated page history'],
  metrics: ['Reading page metrics', 'Read page metrics'],
  console: ['Reading console messages', 'Read console messages'],
  errors: ['Reading page errors', 'Read page errors'],
  clearConsole: ['Clearing console messages', 'Cleared console messages'],
  requests: ['Reading network requests', 'Read network requests'],
  clearRequests: ['Clearing network requests', 'Cleared network requests'],
  emulate: ['Changing the viewport', 'Changed the viewport'],
  devices: ['Listing viewport presets', 'Listed viewport presets'],
  vitals: ['Reading page performance', 'Read page performance'],
  webmcpList: ['Listing page tools', 'Listed page tools'],
  webmcpInvoke: ['Calling a page tool', 'Called a page tool'],
  webmcpEvents: ['Reading page tool events', 'Read page tool events'],
  reactEnable: ['Enabling React diagnostics', 'Enabled React diagnostics'],
  reactTree: ['Reading React components', 'Read React components'],
  reactInspect: ['Inspecting a React component', 'Inspected a React component'],
  reactRenders: ['Reading React render counts', 'Read React render counts'],
  reactSuspense: ['Reading React Suspense boundaries', 'Read React Suspense boundaries'],
  recordStart: ['Starting a tab recording', 'Started a tab recording'],
  recordRestart: ['Restarting a tab recording', 'Restarted a tab recording'],
  recording: ['Checking a tab recording', 'Checked a tab recording'],
  recordStop: ['Saving a tab recording', 'Saved a tab recording'],
  pdf: ['Saving a PDF', 'Saved a PDF'],
  profileStart: ['Starting a CPU profile', 'Started a CPU profile'],
  profileStop: ['Saving a CPU profile', 'Saved a CPU profile'],
  traceStart: ['Starting a performance trace', 'Started a performance trace'],
  traceStop: ['Saving a performance trace', 'Saved a performance trace'],
  harStart: ['Starting a network recording', 'Started a network recording'],
  harStop: ['Saving a redacted HAR', 'Saved a redacted HAR'],
  downloads: ['Listing tab downloads', 'Listed tab downloads'],
  waitForDownload: ['Waiting for a download', 'Finished waiting for a download'],
  keyDown: ['Holding a key', 'Held a key'],
  keyUp: ['Releasing a key', 'Released a key'],
  mouseDown: ['Holding a mouse button', 'Held a mouse button'],
  mouseUp: ['Releasing a mouse button', 'Released a mouse button'],
  dialogInfo: ['Reading a dialog', 'Read a dialog'],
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
