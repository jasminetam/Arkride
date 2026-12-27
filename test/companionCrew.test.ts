import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  achievement,
  befriend,
  bond,
  collectionOf,
  decorate,
  drawShiny,
  furniture,
  gear,
  habitat,
  newCrew,
  pets,
  progressCrew as atDate,
  requirement,
  restoreCrew,
  rewardName,
  shinyNames,
  shinyPet,
  slotOf,
  toggleEvolution,
  toggleGear,
  toggleShiny,
  unlocked,
  unlockHint,
  type CrewRecord,
} from '../src/renderer/companionCrew.ts';
import type { CompanionState, PetEvent } from '../src/shared/companion.ts';

const state: CompanionState = { mood: 'running', title: 'Demo', detail: '', workers: 0, others: 0 };
const ordinaryDay = new Date(2026, 5, 1);
function progressCrew(record: CrewRecord, snapshot: CompanionState) {
  return atDate(record, snapshot, ordinaryDay);
}
function event(at: number, kind: PetEvent['kind'], project = 'garden'): PetEvent {
  return { id: `event-${at}`, at, kind, project, workers: 0 };
}

test('shared play is symmetric and unlocks exactly at 2, 5 and 9 starts without affecting other pairs', () => {
  const crew = newCrew(0);
  const levels = [0, 0, 1, 1, 1, 2, 2, 2, 2, 3];
  assert.equal(befriend(crew, 'mint', 'mint'), crew.bonds);
  for (let points = 0; points <= 9; points++) {
    assert.deepEqual(bond(crew, 'orange', 'mint'), { points, level: levels[points] });
    assert.deepEqual(bond(crew, 'mint', 'orange'), bond(crew, 'orange', 'mint'));
    assert.deepEqual(bond(crew, 'mint', 'blue'), { points: 0, level: 0 });
    const previous = crew.bonds;
    crew.bonds = points % 2 ? befriend(crew, 'mint', 'orange') : befriend(crew, 'orange', 'mint');
    if (points === 9) assert.equal(crew.bonds, previous);
    else assert.equal(bond({ ...crew, bonds: previous }, 'orange', 'mint').points, points);
  }
  assert.equal(bond(crew, 'orange', 'orange').level, 0);
  assert.deepEqual(crew.pending, []);
});

test('all ten friendships and the simulated weather survive reload with no passive progress or decay', () => {
  const crew = newCrew(0);
  crew.weather = 'Snow';
  crew.rain = true;
  let n = 0;
  for (const a of pets)
    for (const b of pets)
      if (a < b) {
        const points = (n++ % 9) + 1;
        for (let i = 0; i < points; i++) crew.bonds = befriend(crew, b, a);
      }
  const restored = restoreCrew(JSON.parse(JSON.stringify(crew)), 99999999);
  assert.equal(restored.weather, 'Snow');
  assert.equal(restored.rain, true);
  assert.equal(Object.keys(restored.bonds).length, 10);
  const after = progressCrew(restored, { ...state, petEvents: [event(4, 'pass'), event(5, 'handoff')] });
  n = 0;
  for (const a of pets) for (const b of pets) if (a < b) assert.equal(bond(after, a, b).points, (n++ % 9) + 1);
});

test('old saves retain rainy days in Auto and invalid friendship data cannot unlock games', () => {
  const legacy = { favourite: 'orange', adoptedAt: 4, rain: true };
  const before = restoreCrew(legacy, 8);
  assert.equal(before.weather, 'Auto');
  assert.equal(before.rain, true);
  assert.deepEqual(before.bonds, {});
  const restored = restoreCrew({ ...legacy, weather: 'Heat', bonds: { 'blue:mint': 17, 'blue:gold': '9', 'blue:purple': 2.7, 'blue:orange': -2, 'mint:mint': 9, 'mint:unknown': 8 } }, 8);
  assert.equal(restored.weather, 'Auto');
  assert.deepEqual(restored.bonds, { 'blue:mint': 9 });
});

// UUID-shaped fixtures, never a random draw or a wall-clock dependency.
const finishes = Array.from({ length: 256 }, (_, i) => ({ ...event(i + 1, 'complete'), id: `e30fc7af-842d-4d56-a301-${i.toString(16).padStart(12, '0')}` }));
const misses = finishes.filter(e => drawShiny(e.id) % 20 !== 0);
const lucky = finishes.find(e => drawShiny(e.id) % 20 === 0)!;

test('a lucky completion discovers immediately, saves the reveal and allows a reversible per-pet palette', () => {
  const initial = newCrew(1);
  assert.equal(toggleShiny(initial, 'orange'), initial.shiny);
  const snapshot = { ...state, petEvents: [lucky, lucky] };
  const crew = progressCrew(initial, snapshot);
  assert.equal(crew.discovered.length, 1);
  const [pet] = crew.discovered;
  const name = shinyNames[pet];
  assert.equal(shinyPet(name), pet);
  assert.equal(shinyPet(pet), undefined);
  assert.equal(rewardName(name), name);
  assert.equal(unlocked(initial, name), false);
  assert.equal(unlocked(crew, name), true);
  assert.equal(crew.drySpell, 0);
  assert.deepEqual(crew.shiny, []);
  assert.deepEqual(crew.pending, [name, 'Garden cloak']);
  assert.deepEqual(crew.history, crew.pending);
  crew.shiny = toggleShiny(crew, pet);
  assert.deepEqual(crew.shiny, [pet]);
  const restored = restoreCrew(JSON.parse(JSON.stringify(crew)), 100);
  assert.deepEqual(restored, crew);
  restored.pending = [];
  assert.equal(progressCrew(restored, snapshot), restored);
  assert.deepEqual(toggleShiny(restored, pet), []);
  assert.deepEqual(restoreCrew(restored, 200).pending, []);
});

test('every twentieth distinct unlucky finish guarantees a new shiny, including across overlapping logs and restarts', () => {
  let crew = newCrew(1);
  for (let i = 0; i < 5; i++) {
    const end = (i + 1) * 20;
    crew = progressCrew(crew, { ...state, petEvents: misses.slice(Math.max(0, end - 64), end - 1) });
    assert.equal(crew.drySpell, 19);
    assert.equal(crew.discovered.length, i);
    crew = restoreCrew(JSON.parse(JSON.stringify(crew)), 200);
    const snapshot = { ...state, petEvents: misses.slice(Math.max(0, end - 64), end) };
    crew = progressCrew(crew, snapshot);
    assert.equal(crew.drySpell, 0);
    assert.equal(crew.discovered.length, i + 1);
    assert.equal(progressCrew(crew, snapshot), crew);
  }
  assert.deepEqual(new Set(crew.discovered), new Set(pets));
  assert.equal(crew.recentCompletions.length, 64);
  assert.deepEqual(
    crew.history.filter(shinyPet),
    [...crew.discovered].reverse().map(pet => shinyNames[pet]),
  );
  const after = progressCrew(crew, { ...state, petEvents: misses.slice(100, 125) });
  assert.equal(after.drySpell, 0);
  assert.deepEqual(after.history, crew.history);
  assert.deepEqual(after.pending, crew.pending);
  crew.shiny = toggleShiny(crew, 'mint');
  crew.shiny = toggleShiny(crew, 'blue');
  assert.deepEqual(toggleShiny(restoreCrew(crew, 300), 'mint'), ['blue']);
});

test('same-time completions survive scrapbook eviction, older snapshots and repeated IDs without rerolling', () => {
  const sameTime = misses.slice(0, 65).map(e => ({ ...e, at: 500 }));
  const first = progressCrew(newCrew(1), { ...state, petEvents: sameTime.slice(0, 64) });
  assert.equal(first.drySpell, 4);
  assert.equal(first.scrapbook.length, 32);
  const restored = restoreCrew(first, 501);
  assert.equal(progressCrew(restored, { ...state, petEvents: sameTime.slice(0, 20) }), restored);
  const next = progressCrew(restored, { ...state, petEvents: [...sameTime.slice(1), sameTime[63]] });
  assert.equal(next.drySpell, 5);
  assert.equal(next.recentCompletions.length, 64);
  assert.equal(progressCrew(next, { ...state, petEvents: [misses[0]] }), next);
  const evicted = progressCrew(next, { ...state, petEvents: Array.from({ length: 32 }, (_, i) => event(501 + i, 'pass')) });
  assert.equal(progressCrew(evicted, { ...state, petEvents: sameTime.slice(1) }), evicted);
});

test('old scrapbook finishes and non-completion activity never roll a shiny', () => {
  const old = { adoptedAt: 5, favourite: 'mint', scrapbook: [lucky] };
  const crew = restoreCrew(old, 100);
  assert.deepEqual(crew.discovered, []);
  assert.deepEqual(crew.pending, []);
  assert.equal(crew.drySpell, 0);
  assert.equal(progressCrew(crew, { ...state, petEvents: [lucky] }), crew);
  const activity = progressCrew(crew, { ...state, petEvents: [event(300, 'pass'), event(301, 'handoff'), event(302, 'commit'), event(303, 'bug')] });
  assert.equal(activity.drySpell, 0);
  assert.deepEqual(activity.discovered, []);
  const cleaned = restoreCrew({ ...old, discovered: ['mint', 'mint', 'unknown'], shiny: ['orange', 'mint', 'mint'], drySpell: 20, pending: ['Rose quartz', 'Blue opal'] }, 400);
  assert.deepEqual(cleaned.discovered, ['mint']);
  assert.deepEqual(cleaned.shiny, ['mint']);
  assert.deepEqual(cleaned.pending, ['Blue opal']);
  assert.equal(cleaned.drySpell, 0);
});

test('the same ordered UUID stream gives identical discoveries with one-at-a-time or batched delivery', () => {
  const batch = progressCrew(newCrew(1), { ...state, petEvents: finishes.slice(0, 64) });
  const stream = finishes.slice(0, 64).reduce((crew, finish) => progressCrew(crew, { ...state, petEvents: [finish] }), newCrew(1));
  assert.deepEqual(batch.discovered, stream.discovered);
  assert.equal(batch.drySpell, stream.drySpell);
  assert.deepEqual(batch.recentCompletions, stream.recentCompletions);
  assert.deepEqual(new Set(batch.pending), new Set(stream.pending));
  assert.equal(batch.discovered.length, new Set(batch.discovered).size);
});

test('a burst queues only new gear, furniture and forms; replay and reload cannot celebrate acknowledged rewards again', () => {
  const initial = newCrew(7);
  assert.deepEqual(initial.history, []);
  assert.deepEqual(initial.pending, []);
  assert.deepEqual(
    furniture.filter(item => unlocked(initial, item)),
    ['Oak stool', 'Fern pot', 'Star print', 'Braided rug'],
  );
  const petEvents = [event(1, 'commit'), event(2, 'pass'), event(3, 'pass')];
  const first = progressCrew(initial, { ...state, petEvents });
  assert.deepEqual(first.pending, ['Bee suit', 'Reading chair', 'gold', 'Backpack', 'Tiny desk', 'blue']);
  assert.deepEqual(first.history, first.pending);
  assert.deepEqual(first.evolved, []);
  assert.deepEqual(first.rooms, {});
  assert.equal(progressCrew(first, { ...state, petEvents }), first);
  const next = progressCrew(first, { ...state, petEvents: [...petEvents, event(4, 'bug')] });
  const latest = ['Wizard hat', 'Lava lamp', 'mint'];
  assert.deepEqual(next.pending, [...first.pending, ...latest]);
  assert.deepEqual(next.history, [...latest, ...first.history]);
  const restored = restoreCrew(JSON.parse(JSON.stringify(next)), 20);
  assert.deepEqual(restored, next);
  restored.pending = restored.pending.filter(item => !first.pending.includes(item));
  const replayed = progressCrew(restoreCrew(restored, 30), { ...state, petEvents: [...petEvents, event(4, 'bug'), event(5, 'commit')] });
  assert.deepEqual(replayed.pending, latest);
  assert.deepEqual(replayed.history, next.history);
  replayed.pending = [];
  assert.deepEqual(restoreCrew(replayed, 50).pending, []);
});

test('legacy saves archive unlocked furniture and forms without retroactive celebrations', () => {
  const old = { adoptedAt: 5, favourite: 'mint', earned: ['Backpack', 'Captain’s hat'], bugs: ['fix'], souvenirs: ['a', 'b', 'c'], scrapbook: [event(8, 'handoff'), event(7, 'pass')] };
  const restored = restoreCrew(old, 100);
  assert.deepEqual(restored.pending, []);
  assert.deepEqual(restored.rooms, {});
  assert.deepEqual(restored.evolved, []);
  assert.deepEqual(
    new Set(restored.history),
    new Set([
      'Backpack',
      'Tiny desk',
      'blue',
      'Captain’s hat',
      'orange',
      'Wizard hat',
      'Lava lamp',
      'mint',
      'Garden cloak',
      'Pilot goggles',
      'Fish tank',
      'Moon suit',
      'Bookshelf',
      'purple',
      'Bee suit',
      'Reading chair',
      'gold',
      'Sprout',
      'Cuckoo clock',
    ]),
  );
  assert.equal(progressCrew(restored, { ...state, petEvents: [event(7, 'pass'), event(8, 'handoff')] }), restored);
  const after = progressCrew(restored, { ...state, petEvents: [event(9, 'release')] });
  assert.deepEqual(after.pending, ['Star forge', 'Rocket suit']);
  assert.deepEqual(after.history, [...after.pending, ...restored.history]);
});

test('personal and project rooms stay separate; placement rejects locked, duplicate and misplaced decorations', () => {
  const crew = newCrew(3);
  assert.equal(decorate(crew, 'garden', 'left', 'Tiny desk'), crew.rooms);
  assert.equal(decorate(crew, 'garden', 'wall', 'Oak stool'), crew.rooms);
  assert.equal(decorate(crew, 'garden', 'right', 'Star print'), crew.rooms);
  assert.equal(decorate(crew, 'garden', 'floor', 'Star print'), crew.rooms);
  crew.rooms = decorate(crew, '', 'left', 'Oak stool');
  crew.rooms = decorate(crew, 'garden', 'left', 'Oak stool');
  crew.rooms = decorate(crew, 'garden', 'wall', 'Star print');
  crew.rooms = decorate(crew, 'garden', 'floor', 'Braided rug');
  const previous = crew.rooms;
  crew.rooms = decorate(crew, 'garden', 'right', 'Oak stool');
  assert.equal(previous.garden.left, 'Oak stool');
  assert.equal(crew.rooms.garden.left, undefined);
  crew.rooms = decorate(crew, 'orbit', 'left', 'Fern pot');
  crew.rooms = decorate(crew, 'garden', 'wall', null);
  assert.deepEqual(restoreCrew(JSON.parse(JSON.stringify(crew)), 100).rooms, {
    '': { left: 'Oak stool' },
    garden: { right: 'Oak stool', floor: 'Braided rug' },
    orbit: { left: 'Fern pot' },
  });
  const rewarded = progressCrew(crew, { ...state, petEvents: [event(1, 'commit')] });
  assert.equal(decorate(rewarded, 'garden', 'left', 'Tiny desk').garden.left, 'Tiny desk');
  assert.equal(decorate(rewarded, 'orbit', 'left', null).orbit, undefined);
});

test('evolutions are opt-in per pet and survive favourite switches without changing gear', () => {
  const initial = newCrew(1);
  assert.equal(toggleEvolution(initial, 'orange'), initial.evolved);
  assert.match(unlockHint(initial, 'orange'), /5 workers/);
  assert.ok(unlockHint(initial, 'Bookshelf').includes('0/3'));
  const crew = progressCrew(initial, { ...state, workers: 5, petEvents: [event(1, 'bug')] });
  assert.equal(rewardName('orange'), 'Solar marshal');
  assert.equal(rewardName('Lava lamp'), 'Lava lamp');
  assert.equal(rewardName('Wizard hat'), 'Wizard hat');
  crew.outfits = toggleGear(crew, 'Wizard hat');
  crew.evolved = toggleEvolution(crew, 'orange');
  crew.favourite = 'mint';
  crew.evolved = toggleEvolution(crew, 'mint');
  const restored = restoreCrew(JSON.parse(JSON.stringify(crew)), 5);
  assert.deepEqual(restored.evolved, ['orange', 'mint']);
  assert.deepEqual(toggleEvolution(restored, 'orange'), ['mint']);
  assert.deepEqual(restored.outfits.orange, { accessory: 'Wizard hat' });
});

test('restoration strips invalid placements, locked forms and forged or repeated reward notices', () => {
  const restored = restoreCrew(
    {
      ...newCrew(3),
      earned: ['Backpack'],
      rooms: { demo: { left: 'Tiny desk', right: 'Tiny desk', wall: 'Oak stool', floor: 'Cloud rug' } },
      evolved: ['blue', 'blue', 'purple', 'bogus'],
      pending: ['Backpack', 'Backpack', 'Oak stool', 'purple', 'bogus'],
      history: ['blue', 'blue', 'Oak stool', 'bogus'],
    },
    5,
  );
  assert.deepEqual(restored.rooms, { demo: { left: 'Tiny desk' } });
  assert.deepEqual(restored.evolved, ['blue']);
  assert.deepEqual(restored.pending, ['Backpack']);
  assert.deepEqual(restored.history, ['blue', 'Backpack', 'Tiny desk']);
});

test('holiday pairs are awarded on local date changes, and remain wearable after the window and restart', () => {
  let crew = newCrew(7);
  for (const [date, festival, costume, accessory] of [
    [new Date(2026, 1, 17), 'Lunar New Year', 'Brocade robe', 'Red lantern'],
    [new Date(2026, 9, 25), 'Halloween', 'Bat cloak', 'Pumpkin hat'],
    [new Date(2026, 11, 26), 'Christmas', 'Holly coat', 'Santa hat'],
  ] as const) {
    assert.equal(achievement(costume, crew).current, 0);
    assert.equal(achievement(accessory, crew).current, 0);
    const holiday = atDate(crew, state, date);
    assert.deepEqual(holiday.earned, [...crew.earned, costume, accessory]);
    assert.deepEqual(holiday.pending, [...crew.pending, accessory, costume]);
    assert.deepEqual(holiday.history, [accessory, costume, ...crew.history]);
    assert.equal(atDate(holiday, state, date), holiday);
    assert.equal(collectionOf(costume), festival);
    assert.equal(collectionOf(accessory), festival);
    assert.equal(achievement(costume, holiday).current, 1);
    assert.equal(achievement(accessory, holiday).goal, 1);
    holiday.outfits = toggleGear(holiday, costume);
    holiday.outfits = toggleGear(holiday, accessory);
    crew = restoreCrew(JSON.parse(JSON.stringify(holiday)), new Date(2027, 0, 1).getTime());
    assert.equal(atDate(crew, state, new Date(2027, 0, 1)), crew);
    assert.deepEqual(crew.outfits.orange, { costume, accessory });
    assert.deepEqual(crew.earned, holiday.earned);
  }
});

test('legendary milestones count distinct fixes and projects, not repeated events or tasks', () => {
  const bugs = Array.from({ length: 25 }, (_, i) => event(i, 'bug'));
  const projects = Array.from({ length: 7 }, (_, i) => event(30 + i, 'complete', `project-${i}`));
  const below = progressCrew(newCrew(0), { ...state, petEvents: [...bugs.slice(0, 24), bugs[23], ...projects.slice(0, 6), event(39, 'complete', 'project-0')] });
  assert.equal(below.earned.includes('Phoenix mantle'), false);
  assert.equal(below.earned.includes('Aurora veil'), false);
  assert.equal(achievement('Phoenix mantle', below).current, 24);
  assert.equal(achievement('Aurora veil', below).current, 6);
  const snapshot = { ...state, petEvents: [event(40, 'bug'), event(41, 'complete', 'project-6')] };
  const unlocked = progressCrew(below, snapshot);
  assert.equal(progressCrew(unlocked, snapshot), unlocked);
  for (const [costume, goal] of [
    ['Phoenix mantle', 25],
    ['Aurora veil', 7],
  ] as const) {
    assert.ok(unlocked.earned.includes(costume));
    assert.equal(collectionOf(costume), 'Legendary');
    assert.equal(slotOf(costume), 'costume');
    assert.equal(achievement(costume, unlocked).goal, goal);
    assert.equal(achievement(costume, unlocked).current, goal);
  }
});

test('Star forge checks three independent goals, including when the final condition is a live worker count', () => {
  const projects = ['a', 'b', 'c'].map((name, i) => event(i, 'complete', name));
  const first = progressCrew(newCrew(0), { ...state, petEvents: projects });
  assert.equal(achievement('Star forge', first).current, 1);
  const second = progressCrew(first, { ...state, petEvents: [event(4, 'release'), event(5, 'release')] });
  assert.equal(achievement('Star forge', second).current, 2);
  assert.match(achievement('Star forge', second).hint, /Captain/);
  assert.equal(second.earned.includes('Star forge'), false);
  const final = progressCrew(second, { ...state, workers: 5 });
  assert.equal(achievement('Star forge', final).current, 3);
  assert.equal(slotOf('Star forge'), 'costume');
  assert.ok(final.earned.includes('Star forge'));
  assert.equal(progressCrew(final, { ...state, workers: 5 }), final);
});

test('restoring pre-collection progress backfills legendary unlocks but does not infer holiday attendance', () => {
  const saved = { ...newCrew(5), earned: ['Rocket suit', 'Captain’s hat'], souvenirs: Array.from({ length: 7 }, (_, i) => `s${i}`), bugs: Array.from({ length: 25 }, (_, i) => `b${i}`) };
  const restored = restoreCrew(saved, new Date(2026, 11, 25).getTime());
  assert.equal(restored.earned.includes('Santa hat'), false);
  assert.equal(restored.earned.includes('Holly coat'), false);
  for (const item of gear) {
    const { current, goal } = achievement(item, restored);
    assert.equal(current === goal, restored.earned.includes(item), item);
    if (collectionOf(item) === 'Legendary') assert.ok(restored.earned.includes(item));
  }
  assert.deepEqual(restoreCrew(restored, 0), restored);
});

test('only successful milestones unlock gear; replay does not replace a chosen item', () => {
  const initial = newCrew(100);
  const failed = progressCrew(initial, { ...state, workers: 4, petEvents: [event(1, 'fail'), event(2, 'conflict')] });
  assert.deepEqual(failed.earned, ['Star cape', 'Bow tie']);
  assert.deepEqual(failed.outfits, {});
  const petEvents = [event(3, 'commit'), event(4, 'recovery'), event(5, 'release'), { ...event(6, 'delegation'), workers: 5 }];
  const crew = progressCrew(failed, { ...state, petEvents });
  assert.deepEqual(crew.earned, [...initial.earned, 'Backpack', 'Bandage', 'Rocket suit', 'Captain’s hat']);
  crew.outfits = toggleGear(crew, 'Bandage');
  assert.equal(progressCrew(crew, { ...state, petEvents }), crew);
  assert.equal(progressCrew(crew, { ...state, petEvents: [event(7, 'commit')] }).outfits.orange?.accessory, 'Bandage');
  assert.deepEqual(progressCrew(initial, { ...state, workers: 5 }).earned, [...initial.earned, 'Captain’s hat']);
});

test('bug IDs outlive scrapbook eviction and only 100 distinct fixes earn the net', () => {
  const bugs = Array.from({ length: 100 }, (_, i) => event(i, 'bug'));
  const first = progressCrew(newCrew(0), { ...state, petEvents: bugs.slice(0, 60) });
  const second = progressCrew(first, { ...state, petEvents: bugs.slice(50, 99) });
  assert.equal(second.scrapbook.length, 32);
  assert.equal(second.scrapbook.at(-1)?.at, 67);
  const restored = progressCrew(restoreCrew(JSON.parse(JSON.stringify(second)), 500), { ...state, petEvents: [bugs[0], bugs[1]] });
  assert.equal(restored.bugs.length, 99);
  assert.equal(restored.earned.includes('Golden net'), false);
  assert.match(requirement('Golden net', restored), /99\/100/);
  const complete = progressCrew(restored, { ...state, petEvents: [bugs[99], bugs[99], event(100, 'bug')] });
  assert.deepEqual(complete.earned, [...restored.earned, 'Golden net']);
  assert.equal(complete.bugs.length, 100);
  assert.equal(complete.scrapbook[1].at, 99);
  assert.equal(complete.scrapbook[2].at, 98);
});

test('each favourite keeps two independent slots; a locked item never displaces a worn one', () => {
  const crew = progressCrew(newCrew(10), { ...state, workers: 5, petEvents: [event(1, 'pass'), event(2, 'handoff')] });
  crew.outfits = toggleGear(crew, 'Star cape');
  crew.outfits = toggleGear(crew, 'Bow tie');
  const first = crew.outfits;
  assert.equal(toggleGear(crew, 'Rocket suit'), first);
  crew.outfits = toggleGear(crew, 'Captain’s hat');
  assert.deepEqual(first.orange, { costume: 'Star cape', accessory: 'Bow tie' });
  assert.deepEqual(crew.outfits.orange, { costume: 'Star cape', accessory: 'Captain’s hat' });
  crew.favourite = 'blue';
  crew.outfits = toggleGear(crew, 'Bee suit');
  crew.outfits = toggleGear(crew, 'Sprout');
  assert.deepEqual(restoreCrew(JSON.parse(JSON.stringify(crew)), 100), crew);
  crew.outfits = toggleGear(crew, 'Bee suit');
  assert.deepEqual(crew.outfits.blue, { accessory: 'Sprout' });
  assert.deepEqual(crew.outfits.orange, { costume: 'Star cape', accessory: 'Captain’s hat' });
});

test('old wearing migrates to the favourite and historical progress unlocks new outfits without re-counting', () => {
  const history = [event(1, 'bug'), event(2, 'pass'), event(3, 'handoff'), event(4, 'complete')];
  const legacy = {
    adoptedAt: 7,
    favourite: 'mint',
    names: { mint: 'Fern' },
    rain: true,
    wearing: 'Rocket suit',
    earned: ['Rocket suit', 'Backpack'],
    bugs: ['event-1', 'event-1', 'b', 'c', 'd', 'e'],
    souvenirs: ['garden', 'orbit', 'orbit'],
    scrapbook: [...history].reverse(),
  };
  const crew = restoreCrew(legacy, 100);
  assert.equal(crew.names.mint, 'Fern');
  assert.equal(crew.rain, true);
  assert.equal(crew.adoptedAt, 7);
  assert.deepEqual(crew.outfits, { mint: { costume: 'Rocket suit' } });
  assert.deepEqual(new Set(crew.earned), new Set(['Star cape', 'Bow tie', 'Rocket suit', 'Backpack', 'Wizard hat', 'Flower crown', 'Garden cloak', 'Pilot goggles', 'Bee suit', 'Sprout']));
  assert.equal(crew.bugs.length, 5);
  assert.equal(crew.souvenirs.length, 2);
  assert.equal(progressCrew(crew, { ...state, petEvents: history }), crew);
  assert.deepEqual(restoreCrew({ ...legacy, wearing: 'Backpack' }, 100).outfits, { mint: { accessory: 'Backpack' } });
  assert.deepEqual(restoreCrew({ ...legacy, wearing: 'Golden net' }, 100).outfits, {});
});

test('unreadable data resets safely; locked, unknown and misplaced gear never restore', () => {
  assert.deepEqual(restoreCrew(null, 7), newCrew(7));
  const record = restoreCrew({ ...newCrew(2), earned: ['Fake gear'], outfits: { orange: { costume: 'Bow tie', accessory: 'Bandage' }, blue: { costume: 'Star cape', accessory: 'Fake gear' } } }, 10);
  assert.deepEqual(record.outfits.blue, { costume: 'Star cape' });
  assert.deepEqual(record.outfits.orange, {});
  assert.deepEqual(record.earned, ['Star cape', 'Bow tie']);
});

test('fix and project milestones unlock exactly once at each threshold', () => {
  let crew = newCrew(0);
  const fixes = ['Wizard hat', 'Flower crown', 'Dragon suit'] as const;
  const projects = ['Garden cloak', 'Pilot goggles', 'Moon suit', 'Orbit ring', 'Royal robe'] as const;
  for (let i = 1; i <= 10; i++) {
    const bug = event(2 * i, 'bug');
    const done = event(2 * i + 1, 'complete', `project-${i}`);
    crew = progressCrew(crew, { ...state, petEvents: [bug, bug, done, done] });
    assert.deepEqual(
      fixes.filter(item => crew.earned.includes(item)),
      fixes.slice(0, i < 5 ? 1 : i < 10 ? 2 : 3),
    );
    assert.deepEqual(
      projects.filter(item => crew.earned.includes(item)),
      projects.slice(0, i),
    );
    assert.equal(crew.earned.length, new Set(crew.earned).size);
  }
});

test('completed tasks collect one souvenir per project, even when events share a timestamp', () => {
  const petEvents = Array.from({ length: 35 }, (_, i) => ({ ...event(i, 'complete'), at: 1 }));
  const first = progressCrew(newCrew(0), { ...state, petEvents });
  assert.deepEqual(first.souvenirs, ['garden']);
  const next = progressCrew(first, { ...state, petEvents: [...petEvents, { ...event(36, 'complete', 'orbit'), at: 1 }] });
  assert.deepEqual(next.souvenirs, ['garden', 'orbit']);
  assert.equal(next.scrapbook[0].project, 'orbit');
  assert.equal(next.scrapbook[31].id, 'event-4');
  assert.notEqual(habitat('garden').label, habitat('orbit').label);
});
