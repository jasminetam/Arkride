import { COMPANION_SIZE } from '../shared/companion.ts';

export const GUEST_SIZE = 96;
export const PETS = ['orange', 'mint', 'gold', 'purple', 'blue'] as const;
export type RoamingPet = (typeof PETS)[number];

export function roamingPet(value: unknown): value is RoamingPet {
  return PETS.some(pet => pet === value);
}

/** Four corners, reciprocal house calls, then one pair greets the favourite. Swap partners next circuit. */
export function roamRoute(area: Electron.Rectangle, anchor: Electron.Point, round: number) {
  const width = area.width - GUEST_SIZE;
  const height = area.height - GUEST_SIZE;
  const gap = Math.min(GUEST_SIZE, width / 2);
  const primary = { x: anchor.x + (COMPANION_SIZE - GUEST_SIZE) / 2, y: anchor.y + COMPANION_SIZE - GUEST_SIZE - 12 };
  const point = (x: number, y: number) => ({
    x: Math.round(Math.max(area.x, Math.min(x, area.x + width))),
    y: Math.round(Math.max(area.y, Math.min(y, area.y + height))),
  });
  const homes = Array.from({ length: 4 }, (_, index) => {
    const inset = 0.08 + ((round + index) % 3) * 0.04;
    const home = point(area.x + width * (index % 2 ? 1 - inset : inset), area.y + height * (index < 2 ? inset : 1 - inset));
    // Keep a corner occupied by the main pet clear, including the neighbouring visitor's spot.
    if (Math.abs(home.y - primary.y) < GUEST_SIZE && Math.abs(home.x - primary.x) < gap * 2.5) {
      return point(home.x, primary.y + (index < 2 ? 1 : -1) * GUEST_SIZE * 1.6);
    }
    return home;
  });
  const beside = (home: Electron.Point) => point(home.x + (home.x < area.x + width / 2 ? gap : -gap), home.y);
  const partner = 1 + (round % 3);
  const visit = homes.slice();
  const returnVisit = homes.slice();
  for (let i = 0; i < 4; i++) {
    const other = i ^ partner;
    if (i < other) {
      visit[other] = beside(homes[i]!);
      returnVisit[i] = beside(homes[other]!);
    }
  }
  const greet = returnVisit.slice();
  const caller = round % 4;
  greet[caller] = point(primary.x - gap, primary.y);
  greet[caller ^ partner] = point(primary.x + gap, primary.y);
  return [homes, visit, returnVisit, greet];
}

/** Smooth takeoff and landing. Interpolating within the endpoints keeps the whole window on screen. */
export function roamPosition(from: Electron.Point, to: Electron.Point, fraction: number) {
  const t = fraction * fraction * (3 - 2 * fraction);
  return { x: Math.round(from.x + (to.x - from.x) * t), y: Math.round(from.y + (to.y - from.y) * t) };
}
