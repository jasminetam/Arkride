import { clampCompanion, COMPANION_SIZE } from '../shared/companion.ts';

const CARD_WIDTH = 252;
const MIN_CARD_WIDTH = 180;
const STACK_STEP = 76;

/** One card sits to the left of the pet; two share the extra width equally. */
function stageLeft(width: number, cards: number) {
  return Math.round((width - COMPANION_SIZE) / (cards >= 2 ? 2 : 1));
}

/** Keep the saved square independent of temporary shifts to fit the cards. */
export function companionBounds(position: Electron.Point, area: Electron.Rectangle, cards: number) {
  const anchor = clampCompanion(position, area);
  const count = Math.min(cards, 2);
  const stacked = area.width < COMPANION_SIZE + count * MIN_CARD_WIDTH;
  const width = stacked ? COMPANION_SIZE : Math.min(area.width, COMPANION_SIZE + count * CARD_WIDTH);
  const extraHeight = stacked ? count * STACK_STEP : 0;
  const x = Math.max(area.x, Math.min(anchor.x - stageLeft(width, count), area.x + area.width - width));
  const y = Math.max(area.y, anchor.y - extraHeight);
  return { anchor, bounds: { x, y, width, height: COMPANION_SIZE + extraHeight } };
}

/** Docking never rewrites the free position. The pet's feet are 12px above its square's bottom. */
export function dockedCompanion(area: Electron.Rectangle, owner?: Electron.Rectangle, cards = 0) {
  const position = owner
    ? { x: owner.x + (owner.width - COMPANION_SIZE) / 2, y: owner.y + 12 - COMPANION_SIZE }
    : { x: area.x + area.width - COMPANION_SIZE, y: area.y + area.height - COMPANION_SIZE };
  return companionBounds(position, area, owner ? cards : 0);
}

/** Drag from the visible pet and save where it actually lands, even across layouts. */
export function movedCompanion(bounds: Electron.Rectangle, dx: number, dy: number, area: Electron.Rectangle, cards: number) {
  const x = bounds.x + stageLeft(bounds.width, cards) + dx;
  const y = bounds.y + bounds.height - COMPANION_SIZE + dy;
  const next = companionBounds({ x, y }, area, cards);
  next.anchor.x = next.bounds.x + stageLeft(next.bounds.width, cards);
  next.anchor.y = next.bounds.y + next.bounds.height - COMPANION_SIZE;
  return next;
}
