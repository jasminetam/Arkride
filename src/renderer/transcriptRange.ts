import type { Item } from '../shared/types.ts';

/** Whether the item draws anything. */
export const shows = (item: Item) => (item.kind === 'text' ? !!(item.usage || item.text.trim()) : item.kind === 'thinking' ? !!(item.live || item.text.trim()) : true);

/** Absolute index of the last page before `end`, counting only rows that take space. */
export function transcriptStart(items: Item[], end = items.length) {
  let left = 80;
  while (end > 0 && left) if (shows(items[--end]!)) left--;
  return end;
}

/** Keep the saved row in view, or follow the end when it disappeared. */
export function initialStart(items: Item[], keys: string[], anchor?: string) {
  const index = anchor ? keys.indexOf(anchor) : -1;
  return transcriptStart(items, index < 0 ? items.length : index + 1);
}
