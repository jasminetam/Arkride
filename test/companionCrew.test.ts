import assert from 'node:assert/strict';
import { test } from 'node:test';
import { habitat, newCrew, progressCrew } from '../src/renderer/companionCrew.ts';
import type { CompanionState, PetEvent } from '../src/shared/companion.ts';

const state: CompanionState = { mood: 'running', title: 'Demo', detail: '', workers: 0, others: 0 };
function event(at: number, kind: PetEvent['kind'], project = 'garden'): PetEvent {
  return { id: `event-${at}`, at, kind, project, workers: 0 };
}

test('only successful milestones unlock gear; replay does not replace a chosen item', () => {
  const initial = newCrew(100);
  const failed = progressCrew(initial, { ...state, workers: 4, petEvents: [event(1, 'fail'), event(2, 'conflict')] });
  assert.deepEqual(failed.earned, []);
  const petEvents = [event(3, 'commit'), event(4, 'recovery'), event(5, 'release'), { ...event(6, 'delegation'), workers: 5 }];
  const crew = progressCrew(failed, { ...state, petEvents });
  assert.deepEqual(crew.earned, ['Backpack', 'Bandage', 'Rocket suit', 'Captain’s hat']);
  crew.wearing = 'Bandage';
  assert.equal(progressCrew(crew, { ...state, petEvents }), crew);
  assert.equal(progressCrew(crew, { ...state, petEvents: [event(7, 'commit')] }).wearing, 'Bandage');
  assert.deepEqual(progressCrew(initial, { ...state, workers: 5 }).earned, ['Captain’s hat']);
});

test('bug IDs outlive scrapbook eviction and only 100 distinct fixes earn the net', () => {
  const bugs = Array.from({ length: 100 }, (_, i) => event(i, 'bug'));
  const first = progressCrew(newCrew(0), { ...state, petEvents: bugs.slice(0, 60) });
  const second = progressCrew(first, { ...state, petEvents: bugs.slice(50, 99) });
  assert.equal(second.scrapbook.length, 32);
  assert.equal(second.scrapbook.at(-1)?.at, 67);
  const restored = progressCrew(JSON.parse(JSON.stringify(second)), { ...state, petEvents: [bugs[0], bugs[1]] });
  assert.equal(restored.bugs.length, 99);
  assert.deepEqual(restored.earned, []);
  const complete = progressCrew(restored, { ...state, petEvents: [bugs[99], bugs[99], event(100, 'bug')] });
  assert.deepEqual(complete.earned, ['Golden net']);
  assert.equal(complete.bugs.length, 100);
  assert.equal(complete.scrapbook[1].at, 99);
  assert.equal(complete.scrapbook[2].at, 98);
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
