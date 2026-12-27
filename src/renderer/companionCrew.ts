import type { CompanionState, PetEvent } from '../shared/companion.ts';
import { festivalAt, type Festival } from './companionFestivals.ts';
import { weatherOptions, type Weather } from './villageScenery.ts';

export const pets = ['orange', 'mint', 'gold', 'purple', 'blue'] as const;
export type Pet = (typeof pets)[number];
const legendary = ['Phoenix mantle', 'Aurora veil', 'Star forge'] as const;
const seasonal = {
  Halloween: ['Bat cloak', 'Pumpkin hat'],
  Christmas: ['Holly coat', 'Santa hat'],
  'Lunar New Year': ['Brocade robe', 'Red lantern'],
} as const satisfies Record<Festival, readonly [string, string]>;
const pairs = Object.values(seasonal);
const costumes = ['Star cape', 'Garden cloak', 'Bee suit', 'Dragon suit', 'Moon suit', 'Royal robe', 'Rocket suit', ...legendary, ...pairs.map(([costume]) => costume)] as const;
export const gear = [
  ...costumes,
  'Bow tie',
  'Sprout',
  'Wizard hat',
  'Pilot goggles',
  'Flower crown',
  'Orbit ring',
  'Backpack',
  'Captain’s hat',
  'Golden net',
  'Bandage',
  ...pairs.map(([, accessory]) => accessory),
] as const;
export type Gear = (typeof gear)[number];
export type Slot = 'costume' | 'accessory';
export type Outfit = Partial<Record<Slot, Gear>>;

export function slotOf(item: Gear): Slot {
  return costumes.some(costume => costume === item) ? 'costume' : 'accessory';
}

export const furniture = ['Oak stool', 'Reading chair', 'Tiny desk', 'Bookshelf', 'Fern pot', 'Lava lamp', 'Fish tank', 'Moon lamp', 'Star print', 'Cuckoo clock', 'Braided rug', 'Cloud rug'] as const;
export type Furniture = (typeof furniture)[number];
export type Room = Partial<Record<'left' | 'right' | 'wall' | 'floor', Furniture>>;
export const forms: Record<Pet, string> = {
  orange: 'Solar marshal',
  mint: 'Jade sage',
  gold: 'Thunder comet',
  purple: 'Astral scribe',
  blue: 'Titan mechanic',
};
export const shinyNames = { orange: 'Rose quartz', mint: 'Blue opal', gold: 'Amethyst', purple: 'Sunstone', blue: 'Jade tide' } as const;
export type Shiny = (typeof shinyNames)[Pet];
export type Reward = Gear | Furniture | Pet | Shiny;

export function shinyPet(item: Reward): Pet | undefined {
  return pets.find(pet => shinyNames[pet] === item);
}

// Fold the random event UUID once, so overlapping snapshots and reloads always
// give the same roll. The quotient selects a pet independently of the remainder.
export function drawShiny(id: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return (hash ^ (hash >>> 16)) >>> 0;
}
const completionLimit = 64;
export const shinyOdds = 20;

// Furniture and forms share the original milestone; there is no second ledger of grants.
const requires: Record<Furniture | Pet, Gear | null> = {
  'Oak stool': null,
  'Reading chair': 'Bee suit',
  'Tiny desk': 'Backpack',
  Bookshelf: 'Moon suit',
  'Fern pot': null,
  'Lava lamp': 'Wizard hat',
  'Fish tank': 'Pilot goggles',
  'Moon lamp': 'Royal robe',
  'Star print': null,
  'Cuckoo clock': 'Sprout',
  'Braided rug': null,
  'Cloud rug': 'Flower crown',
  orange: 'Captain’s hat',
  mint: 'Wizard hat',
  gold: 'Bee suit',
  purple: 'Moon suit',
  blue: 'Backpack',
};
const linkedRewards = [...furniture, ...pets];

export function rewardName(item: Reward): string {
  return Object.hasOwn(forms, item) ? forms[item as Pet] : item;
}

function milestone(item: Reward): Gear | null {
  return Object.hasOwn(requires, item) ? requires[item as Furniture | Pet] : (item as Gear);
}

export function unlocked(record: CrewRecord, item: Reward): boolean {
  const pet = shinyPet(item);
  if (pet) return record.discovered.includes(pet);
  const key = milestone(item);
  return key === null || record.earned.includes(key);
}

export function unlockHint(record: CrewRecord, item: Reward): string {
  const pet = shinyPet(item);
  if (pet) return record.discovered.includes(pet) ? 'Discovered' : `1 in ${shinyOdds} per completed task · next shiny within ${shinyOdds - record.drySpell}`;
  const key = milestone(item);
  return key === null ? 'Starter' : requirement(key, record);
}

function rewardsFor(earned: Gear[], start: number): Reward[] {
  const rewards: Reward[] = [];
  for (let i = earned.length - 1; i >= start; i--) {
    const item = earned[i];
    if (item === 'Star cape' || item === 'Bow tie') continue;
    rewards.push(item);
    for (const reward of linkedRewards) if (requires[reward] === item) rewards.push(reward);
  }
  return rewards;
}

export const friendshipGames = ['Lanterns', 'Parade', 'Fireworks'] as const;
export const friendshipGoals = [2, 5, 9] as const;

function pairKey(a: Pet, b: Pet) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export const friendPairs = pets.flatMap((a, i) => pets.slice(i + 1).map(b => ({ a, b, key: pairKey(a, b) })));

export function bond(record: CrewRecord, a: Pet, b: Pet) {
  const points = a === b ? 0 : (record.bonds[pairKey(a, b)] ?? 0);
  let level = 0;
  while (level < friendshipGoals.length && points >= friendshipGoals[level]) level++;
  return { points, level };
}

export function befriend(record: CrewRecord, a: Pet, b: Pet): CrewRecord['bonds'] {
  if (a === b) return record.bonds;
  const key = pairKey(a, b);
  const points = record.bonds[key] ?? 0;
  if (points >= friendshipGoals[2]) return record.bonds;
  return { ...record.bonds, [key]: points + 1 };
}

export interface CrewRecord {
  adoptedAt: number;
  favourite: Pet;
  rain: boolean;
  weather: Weather;
  bonds: Record<string, number>;
  names: Record<string, string>;
  outfits: Partial<Record<Pet, Outfit>>;
  rooms: Record<string, Room>;
  evolved: Pet[];
  discovered: Pet[];
  shiny: Pet[];
  drySpell: number;
  recentCompletions: string[];
  pending: Reward[];
  history: Reward[];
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
    weather: 'Auto',
    bonds: {},
    names: { orange: 'Pip', mint: 'Loupe', gold: 'Zip', purple: 'Folio', blue: 'Bolt' },
    outfits: {},
    rooms: {},
    evolved: [],
    discovered: [],
    shiny: [],
    drySpell: 0,
    recentCompletions: [],
    pending: [],
    history: [],
    earned: ['Star cape', 'Bow tie'],
    bugs: [],
    souvenirs: [],
    scrapbook: [],
  };
}

export function toggleShiny(record: CrewRecord, pet: Pet): Pet[] {
  if (!record.discovered.includes(pet)) return record.shiny;
  return record.shiny.includes(pet) ? record.shiny.filter(active => active !== pet) : [...record.shiny, pet];
}

export function toggleEvolution(record: CrewRecord, pet: Pet): Pet[] {
  if (!unlocked(record, pet)) return record.evolved;
  return record.evolved.includes(pet) ? record.evolved.filter(active => active !== pet) : [...record.evolved, pet];
}

function fits(slot: keyof Room, item: Furniture) {
  const index = furniture.indexOf(item);
  if (index < 0) return false;
  if (index < 8) return slot === 'left' || slot === 'right';
  return slot === (index < 10 ? 'wall' : 'floor');
}

export function decorate(record: CrewRecord, key: string, slot: keyof Room, item: Furniture | null): CrewRecord['rooms'] {
  const { rooms } = record;
  const current = rooms[key];
  if ((current?.[slot] ?? null) === item || (item !== null && (!fits(slot, item) || !unlocked(record, item)))) return rooms;
  const room = { ...current };
  if (item === null) delete room[slot];
  else {
    if (room.left === item) delete room.left;
    if (room.right === item) delete room.right;
    room[slot] = item;
  }
  const updated = { ...rooms, [key]: room };
  if (!Object.keys(room).length) delete updated[key];
  return updated;
}

export function toggleGear(record: CrewRecord, item: Gear): CrewRecord['outfits'] {
  const { favourite, outfits } = record;
  if (!record.earned.includes(item)) return outfits;
  const outfit = { ...outfits[favourite] };
  const slot = slotOf(item);
  if (outfit[slot] === item) delete outfit[slot];
  else outfit[slot] = item;
  return { ...outfits, [favourite]: outfit };
}

type Count = 'bugs' | 'souvenirs';
const clues: Record<Gear, string | [Count, number]> = {
  'Star cape': 'Starter',
  'Bow tie': 'Starter',
  'Garden cloak': ['souvenirs', 1],
  'Pilot goggles': ['souvenirs', 2],
  'Moon suit': ['souvenirs', 3],
  'Orbit ring': ['souvenirs', 4],
  'Royal robe': ['souvenirs', 5],
  'Wizard hat': ['bugs', 1],
  'Flower crown': ['bugs', 5],
  'Dragon suit': ['bugs', 10],
  'Golden net': ['bugs', 100],
  'Bee suit': 'Pass a test',
  Sprout: 'Worker handoff',
  Backpack: 'First commit',
  'Captain’s hat': '5 workers',
  'Rocket suit': 'First release',
  Bandage: 'Recovery',
  'Phoenix mantle': ['bugs', 25],
  'Aurora veil': ['souvenirs', 7],
  'Star forge': 'Forge',
  'Bat cloak': 'Halloween',
  'Pumpkin hat': 'Halloween',
  'Holly coat': 'Christmas',
  'Santa hat': 'Christmas',
  'Brocade robe': 'Lunar New Year',
  'Red lantern': 'Lunar New Year',
};

export function collectionOf(item: Gear): 'Classic' | 'Legendary' | Festival {
  if (legendary.some(costume => costume === item)) return 'Legendary';
  const clue = clues[item];
  if (typeof clue === 'string' && Object.hasOwn(seasonal, clue)) return clue as Festival;
  return 'Classic';
}

function forgeConditions(record: CrewRecord) {
  const missing: string[] = [];
  if (record.souvenirs.length < 3) missing.push(`${record.souvenirs.length}/3 project souvenirs`);
  if (!record.earned.includes('Captain’s hat')) missing.push('Captain’s hat');
  if (!record.earned.includes('Rocket suit')) missing.push('Rocket suit');
  return missing;
}

export function achievement(item: Gear, record: CrewRecord): { current: number; goal: number; hint: string } {
  if (item === 'Star forge') {
    const missing = forgeConditions(record);
    return { current: 3 - missing.length, goal: 3, hint: missing.length ? `Still needed: ${missing.join(', ')}` : '3 project souvenirs, Captain’s hat and Rocket suit' };
  }
  const clue = clues[item];
  if (typeof clue === 'string') {
    return { current: record.earned.includes(item) ? 1 : 0, goal: 1, hint: Object.hasOwn(seasonal, clue) ? `Open during ${clue}` : clue };
  }
  const [count, goal] = clue;
  const target = count === 'bugs' ? 'bug' : 'project souvenir';
  return { current: Math.min(record[count].length, goal), goal, hint: `${count === 'bugs' ? 'Fix' : 'Collect'} ${goal} ${target}${goal === 1 ? '' : 's'}` };
}

export function requirement(item: Gear, record: CrewRecord): string {
  if (item === 'Star forge') return `${3 - forgeConditions(record).length}/3 goals`;
  const clue = clues[item];
  if (typeof clue === 'string') return clue;
  const [count, goal] = clue;
  const label = count === 'bugs' ? 'fix' : 'souvenir';
  return `${Math.min(record[count].length, goal)}/${goal} ${goal === 1 ? label : count === 'bugs' ? 'fixes' : 'souvenirs'}`;
}

function awardCounts(record: CrewRecord) {
  let next = record;
  if (!record.earned.includes('Star forge') && !forgeConditions(record).length) next = { ...record, earned: [...record.earned, 'Star forge'] };
  for (const item of gear) {
    const clue = clues[item];
    if (typeof clue !== 'string' && record[clue[0]].length >= clue[1] && !next.earned.includes(item)) next = { ...next, earned: [...next.earned, item] };
  }
  return next;
}

function isMemory(event: unknown): event is PetEvent {
  if (!event || typeof event !== 'object') return false;
  const e = event as Partial<PetEvent>;
  return (
    typeof e.id === 'string' &&
    typeof e.project === 'string' &&
    Number.isFinite(e.at) &&
    Number.isFinite(e.workers) &&
    ['pass', 'handoff', 'complete', 'commit', 'bug', 'release', 'recovery'].some(kind => kind === e.kind)
  );
}

export function restoreCrew(value: unknown, now: number): CrewRecord {
  const fresh = newCrew(now);
  if (!value || typeof value !== 'object') return fresh;
  const saved = value as Partial<CrewRecord> & { wearing?: Gear };
  if (!saved.favourite || !pets.includes(saved.favourite) || !Number.isFinite(saved.adoptedAt)) return fresh;
  const strings = (list: unknown) => (Array.isArray(list) ? [...new Set(list.filter((v): v is string => typeof v === 'string' && !!v))] : []);
  const earned = strings(saved.earned).filter((item): item is Gear => gear.some(known => known === item));
  const record: CrewRecord = {
    ...fresh,
    adoptedAt: saved.adoptedAt ?? now,
    favourite: saved.favourite,
    rain: saved.rain === true,
    weather: saved.weather && weatherOptions.includes(saved.weather) ? saved.weather : 'Auto',
    earned: [...new Set([...fresh.earned, ...earned])],
    bugs: strings(saved.bugs).slice(0, 100),
    souvenirs: strings(saved.souvenirs),
  };
  for (const { key } of friendPairs) {
    const points = saved.bonds?.[key];
    if (typeof points === 'number' && Number.isInteger(points) && points > 0) record.bonds[key] = Math.min(points, friendshipGoals[2]);
  }
  // Replay the retained moments once so a pass or handoff from before the wardrobe
  // update still counts. Longer-lived counters survive even if the page rolled over.
  const history = Array.isArray(saved.scrapbook) ? saved.scrapbook.filter(isMemory).slice(0, 32).reverse() : [];
  const restored = progressEvents(awardCounts(record), history, 'restore');
  restored.discovered = strings(saved.discovered).filter((key): key is Pet => Object.hasOwn(shinyNames, key));
  restored.shiny = strings(saved.shiny).filter((key): key is Pet => restored.discovered.includes(key as Pet));
  const misses = saved.drySpell ?? 0;
  if (Number.isInteger(misses) && misses >= 0 && misses < shinyOdds && restored.discovered.length < pets.length) restored.drySpell = misses;
  // Pre-discovery saves have no watermark. Their archived completions are not live draws.
  restored.recentCompletions = Array.isArray(saved.recentCompletions)
    ? strings(saved.recentCompletions).slice(-completionLimit)
    : history.filter(event => event.kind === 'complete').map(event => event.id);
  for (const pet of pets) {
    const name = saved.names?.[pet];
    if (typeof name === 'string' && name.trim()) restored.names[pet] = name;
    const outfit = saved.outfits?.[pet];
    if (!outfit) continue;
    const valid: Outfit = {};
    for (const slot of ['costume', 'accessory'] as const) {
      const item = outfit[slot];
      if (item && restored.earned.includes(item) && slotOf(item) === slot) valid[slot] = item;
    }
    restored.outfits[pet] = valid;
  }
  if (!saved.outfits && saved.wearing) restored.outfits = toggleGear(restored, saved.wearing);
  restored.evolved = strings(saved.evolved).filter((item): item is Pet => Object.hasOwn(forms, item) && unlocked(restored, item as Pet));
  if (saved.rooms && typeof saved.rooms === 'object') {
    const rooms: [string, Room][] = [];
    for (const [key, room] of Object.entries(saved.rooms)) {
      const valid: Room = {};
      for (const slot of ['left', 'right', 'wall', 'floor'] as const) {
        const item = room?.[slot];
        if (item && fits(slot, item) && unlocked(restored, item) && valid.left !== item) valid[slot] = item;
      }
      if (Object.keys(valid).length) rooms.push([key, valid]);
    }
    restored.rooms = Object.fromEntries(rooms);
  }
  // Replay and migration populate the archive, never the unseen queue.
  const granted = [...restored.discovered.map(pet => shinyNames[pet]).reverse(), ...rewardsFor(restored.earned, 0)];
  const validRewards = (list: unknown) => strings(list).filter((item): item is Reward => granted.includes(item as Reward));
  restored.history = [...new Set([...validRewards(saved.history), ...granted])];
  restored.pending = validRewards(saved.pending);
  return restored;
}

// Many state messages can arrive per second. The Chinese calendar only needs
// consulting once per local day, including when the app stays open overnight.
let lastDay: number | undefined;
let festival: Festival | undefined;
export function progressCrew(record: CrewRecord, state: CompanionState, now = new Date()): CrewRecord {
  const previous = record.earned.length;
  const day = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  if (day !== lastDay) {
    festival = festivalAt(now);
    lastDay = day;
  }
  if (festival) {
    const [costume, accessory] = seasonal[festival];
    const hasCostume = record.earned.includes(costume);
    const hasAccessory = record.earned.includes(accessory);
    if (!hasCostume || !hasAccessory) {
      const earned = record.earned.slice();
      if (!hasCostume) earned.push(costume);
      if (!hasAccessory) earned.push(accessory);
      record = { ...record, earned };
    }
  }
  const events = state.petEvents;
  const captain = !record.earned.includes('Captain’s hat') && (state.workers >= 5 || state.sessions?.some(row => row.workers >= 5));
  const next = events?.length || captain ? progressEvents(record, events, 'live', captain) : record;
  if (next.earned.length === previous && next.discovered === record.discovered) return next;
  const added: Reward[] = [];
  for (let i = next.discovered.length - 1; i >= record.discovered.length; i--) added.push(shinyNames[next.discovered[i]]);
  added.push(...rewardsFor(next.earned, previous));
  return { ...next, history: [...added, ...next.history], pending: [...next.pending, ...added] };
}

function progressEvents(record: CrewRecord, events: PetEvent[] | undefined, source: 'live' | 'restore', captain = false): CrewRecord {
  let next = record;
  let completions: string[] | undefined;
  let drySpell = record.drySpell;
  function earn(item: Gear) {
    if (!next.earned.includes(item)) next = { ...next, earned: [...next.earned, item] };
  }
  if (captain) earn('Captain’s hat');
  // A snapshot contains the recent tail, oldest first. Start after the last recorded
  // moment so equal timestamps don't hide a new event or resurrect an evicted one.
  const last = record.scrapbook[0];
  const start = last && events ? events.findIndex(event => event.id === last.id) + 1 : 0;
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
        }
        break;
      case 'complete': {
        if (source === 'live' && ((last && event.at < last.at) || (completions ?? record.recentCompletions).includes(event.id) || record.scrapbook.some(m => m.id === event.id))) continue;
        if (event.project && !next.souvenirs.includes(event.project)) next = { ...next, souvenirs: [...next.souvenirs, event.project] };
        if (source === 'restore' || next.discovered.length === pets.length) break;
        completions ??= record.recentCompletions.slice();
        completions.push(event.id);
        const roll = drawShiny(event.id);
        drySpell++;
        if (roll % shinyOdds === 0 || drySpell === shinyOdds) {
          const remaining = pets.filter(pet => !next.discovered.includes(pet));
          const pet = remaining[Math.floor(roll / shinyOdds) % remaining.length];
          next = { ...next, discovered: [...next.discovered, pet] };
          drySpell = 0;
        }
        break;
      }
      case 'pass':
        earn('Bee suit');
        break;
      case 'handoff':
        earn('Sprout');
        break;
      default:
        continue;
    }
    if (last && event.at < last.at) continue;
    if (!record.scrapbook.some(m => m.id === event.id) && !memories.some(m => m.id === event.id)) memories.push(event);
  }
  if (completions) {
    if (completions.length > completionLimit) completions.splice(0, completions.length - completionLimit);
    next = { ...next, recentCompletions: completions, drySpell };
  }
  if (record.bugs !== next.bugs || record.souvenirs !== next.souvenirs || record.earned !== next.earned) next = awardCounts(next);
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
