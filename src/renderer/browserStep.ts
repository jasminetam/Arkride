import { BROWSER_ACTIONS, type BrowserToolArgs } from '../shared/browser.ts';
import { browserActionLabel } from '../shared/browserActivity.ts';
import type { ToolStatus } from '../shared/types.ts';

/** Tool arguments can still be streaming. Never use free-form intent, text or addresses as a fallback. */
export function browserStep({ args, status, output }: { args: unknown; status: ToolStatus; output: string }): string {
  const call = args as BrowserToolArgs | null;
  if (!call || !BROWSER_ACTIONS.includes(call.action)) return 'Browser tab';
  const done = status === 'done';
  // Only the located element in a successful pointer result, not the page URL that follows it.
  const target = done && (call.action === 'click' || call.action === 'hover') ? /^(?:Clicked|Moved the mouse to) (e\d+ [\w-]+ "(?:[^"\\]|\\.)*")\. Now at /.exec(output)?.[1] : undefined;
  return browserActionLabel(call, target, done);
}
