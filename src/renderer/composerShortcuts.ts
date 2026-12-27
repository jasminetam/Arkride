import { MAC } from './platform.ts';

export const attachShortcut = MAC ? 'Cmd+U' : 'Ctrl+U';
export const queueShortcut = MAC ? 'Cmd+Enter' : 'Ctrl+Q';

type Key = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

export function composerShortcut(event: Key, mac: boolean) {
  if (event.altKey || !(event.ctrlKey || (mac && event.metaKey))) return;
  if (event.key === 'Enter') return 'queue';
  const key = event.key.toLowerCase();
  if (key === 'u' && !event.shiftKey) return 'attach';
  // Cmd+Q belongs to the application, not the composer.
  if (key === 'q' && event.ctrlKey && !event.metaKey) return 'queue';
}
