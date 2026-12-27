import type { BrowserToolArgs } from '../shared/browser.ts';
import { installPage } from './page.ts';

/** Runs in the same isolated world as installPage. A navigation can replace it between injections. */
function invoke(args: BrowserToolArgs) {
  try {
    return { value: globalThis.arkridePage?.dom(args) };
  } catch (error) {
    return { error: (error as Error).message.slice(0, 500) };
  }
}

export async function domAction(tabId: number, args: BrowserToolArgs, signal: AbortSignal): Promise<string> {
  const target = { tabId };
  const timeout = args.action === 'wait' ? (args.timeout ?? 10_000) : 10_000;
  const { promise: stopped, reject } = Promise.withResolvers<never>();
  const abort = () => reject(signal.reason);
  signal.throwIfAborted();
  signal.addEventListener('abort', abort, { once: true });
  const deadline = self.setTimeout(() => reject(new Error(`The ${args.action} action timed out after ${timeout} ms.`)), timeout);
  let pause: number | undefined;
  try {
    let install = true;
    for (;;) {
      if (install) {
        await Promise.race([chrome.scripting.executeScript({ target, injectImmediately: true, func: installPage }), stopped]);
        signal.throwIfAborted();
      }
      const [frame] = await Promise.race([chrome.scripting.executeScript({ target, injectImmediately: true, func: invoke, args: [args] }), stopped]);
      signal.throwIfAborted();
      const answer = frame?.result;
      if (answer?.error !== undefined) throw new Error(answer.error);
      if (answer?.value != null) return answer.value;
      if (args.action !== 'wait') throw new Error('The page changed during the action. Read it again.');
      install = answer?.value === undefined;
      // Poll from the extension so navigation cannot strand a page-side observer.
      const tick = Promise.withResolvers<void>();
      pause = self.setTimeout(tick.resolve, 100);
      await Promise.race([tick.promise, stopped]);
      signal.throwIfAborted();
    }
  } finally {
    clearTimeout(pause);
    clearTimeout(deadline);
    signal.removeEventListener('abort', abort);
  }
}
