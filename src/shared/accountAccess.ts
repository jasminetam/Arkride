import type { Settings } from './types.ts';

/** `disabled` with one account turned on or off; a provider with none off is dropped. */
export function toggled(disabled: Settings['disabledAccounts'], provider: string, key: string, enabled: boolean) {
  const next = { ...disabled };
  const keys = (next[provider] ?? []).filter(other => other !== key);
  if (!enabled) keys.push(key);
  if (keys.length) next[provider] = keys;
  else delete next[provider];
  return next;
}
