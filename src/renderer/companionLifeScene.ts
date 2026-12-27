const pastimes = ['fish', 'cards', 'fort', 'laptop', 'perch'] as const;
export type LifeScene = (typeof pastimes)[number] | 'cake' | 'gifts' | 'ghosts' | 'snack' | 'rain' | 'recursive' | 'blanket' | 'edge';

/** Only dress still poses: the player's acrobatics already have their own props. */
export function lifeScene(variant: string, turn: number, seed: number, now: Date, adoptedAt: number, rain: boolean): LifeScene | undefined {
  if (variant === 'doze' || variant === 'dream') return 'blanket';
  if (variant === 'peek') return 'edge';
  if (variant !== 'breathe' && variant !== 'blink' && variant !== 'lookAround') return;

  const adoption = new Date(adoptedAt);
  const month = now.getMonth();
  const day = now.getDate();
  if (now.getFullYear() > adoption.getFullYear() && month === adoption.getMonth() && day === adoption.getDate()) return 'cake';
  if (month === 11 && day === 25) return 'gifts';
  if (month === 9 && day === 31) return 'ghosts';
  if (now.getHours() === 0) return 'snack';
  if (rain) return 'rain';
  if (variant === 'lookAround') return 'perch';
  // Stable through renderer updates. A different draw per idle cycle, with a 1 in 4096 easter egg.
  const draw = (seed + turn * 1597) % 4096;
  if (draw === 0) return 'recursive';
  return pastimes[draw % pastimes.length];
}
