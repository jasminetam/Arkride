import type { CompanionState, PetEvent } from '../shared/companion.ts';

export const pets = ['orange', 'mint', 'gold', 'purple', 'blue'] as const;
export type Pet = (typeof pets)[number];
export const gear = ['Backpack', 'Captain’s hat', 'Golden net', 'Rocket suit', 'Bandage'] as const;
type Gear = (typeof gear)[number];

export interface CrewRecord {
  adoptedAt: number;
  favourite: Pet;
  rain: boolean;
  names: Record<string, string>;
  wearing: Gear | null;
  earned: Gear[];
  bugs: string[];
  souvenirs: string[];
  scrapbook: PetEvent[];
}

export function newCrew(adoptedAt: number): CrewRecord {
  return {
    adoptedAt,
    favourite: 'orange',
    rain: false,
    names: { orange: 'Pip', mint: 'Loupe', gold: 'Zip', purple: 'Folio', blue: 'Bolt' },
    wearing: null,
    earned: [],
    bugs: [],
    souvenirs: [],
    scrapbook: [],
  };
}

// Event batches overlap. Retain exact IDs for the finite bug milestone even after the scrapbook rolls over.
export function progressCrew(record: CrewRecord, state: CompanionState): CrewRecord {
  const events = state.petEvents;
  const captain = !record.earned.includes('Captain’s hat') && (state.workers >= 5 || state.sessions?.some(row => row.workers >= 5));
  if (!events?.length && !captain) return record;
  let next = record;
  function earn(item: Gear) {
    if (!next.earned.includes(item)) next = { ...next, earned: [...next.earned, item] };
  }
  if (captain) earn('Captain’s hat');
  // A snapshot contains the recent tail, oldest first. Start after the last recorded
  // moment so equal timestamps don't hide a new event or resurrect an evicted one.
  const last = record.scrapbook[0];
  const start = last && events ? events.findLastIndex(event => event.id === last.id) + 1 : 0;
  const memories: PetEvent[] = [];
  for (let i = start; events && i < events.length; i++) {
    const event = events[i];
    if (event.workers >= 5) earn('Captain’s hat');
    switch (event.kind) {
      case 'commit':
        earn('Backpack');
        break;
      case 'release':
        earn('Rocket suit');
        break;
      case 'recovery':
        earn('Bandage');
        break;
      case 'bug':
        if (next.bugs.length < 100 && !next.bugs.includes(event.id)) {
          next = { ...next, bugs: [...next.bugs, event.id] };
          if (next.bugs.length === 100) earn('Golden net');
        }
        break;
      case 'complete':
        if (event.project && !next.souvenirs.includes(event.project)) next = { ...next, souvenirs: [...next.souvenirs, event.project] };
        break;
      case 'pass':
      case 'handoff':
        break;
      default:
        continue;
    }
    if (last && event.at < last.at) continue;
    if (!record.scrapbook.some(m => m.id === event.id) && !memories.some(m => m.id === event.id)) memories.push(event);
  }
  return memories.length ? { ...next, scrapbook: [...memories.reverse(), ...record.scrapbook].slice(0, 32) } : next;
}

const habitats = [
  { name: 'Fern grove', color: '#67e4af', souvenir: 'Clover' },
  { name: 'Moon bay', color: '#74caff', souvenir: 'Pearl' },
  { name: 'Honey hill', color: '#ffce4a', souvenir: 'Sunflower' },
  { name: 'Dusk ridge', color: '#ca9bff', souvenir: 'Crystal' },
];

export function habitat(project: string) {
  let hash = 0;
  for (let i = 0; i < project.length; i++) hash = Math.imul(hash, 31) + project.charCodeAt(i);
  const index = hash >>> 0;
  const place = habitats[index % habitats.length];
  return { ...place, label: `${place.name} · ${index.toString(36).slice(-4).toUpperCase()}` };
}
