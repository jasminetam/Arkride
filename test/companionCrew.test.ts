import assert from 'node:assert/strict';
import { test } from 'node:test';
import { habitat, newCrew, progressCrew, requirement, restoreCrew, toggleGear } from '../src/renderer/companionCrew.ts';
import type { CompanionState, PetEvent } from '../src/shared/companion.ts';

const state: CompanionState = { mood: 'running', title: 'Demo', detail: '', workers: 0, others: 0 };
function event(at: number, kind: PetEvent['kind'], project = 'garden'): PetEvent {
  return { id: `event-${at}`, at, kind, project, workers: 0 };
}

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
