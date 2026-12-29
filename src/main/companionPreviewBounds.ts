import { previewGrid } from '../shared/companion.ts';

const GAP = 8;

/** Prefer the sides, then above or below if this leaves more room beside expanded cards. */
export function previewBounds(pet: Electron.Rectangle, area: Electron.Rectangle, count: number): Electron.Rectangle {
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const after = pet.x + pet.width + GAP;
  const below = pet.y + pet.height + GAP;
  const left = previewGrid(pet.x - GAP - area.x, area.height, count);
  const next = previewGrid(right - after, area.height, count);
  const above = previewGrid(area.width, pet.y - GAP - area.y, count);
  const under = previewGrid(area.width, bottom - below, count);
  let best = left;
  for (const grid of [next, above, under]) if (grid.scale > best.scale) best = grid;
  // A session window can occupy the entire work area on a very small display.
  if (!best.scale) best = previewGrid(area.width, area.height, count);
  const { width, height } = best;
  const x = best === left ? pet.x - GAP - width : best === next ? after : pet.x + Math.round((pet.width - width) / 2);
  const y = best === above ? pet.y - GAP - height : best === under ? below : pet.y + Math.round((pet.height - height) / 2);
  return { x: Math.max(area.x, Math.min(x, right - width)), y: Math.max(area.y, Math.min(y, bottom - height)), width, height };
}
