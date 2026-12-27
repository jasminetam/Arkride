import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lifeScene } from '../src/renderer/companionLifeScene.ts';

const adoptedAt = new Date(2025, 6, 10, 15).getTime();
const day = new Date(2026, 3, 1, 12);

test('calendar follows local days and celebrates only after a full calendar year', () => {
  const on = (date: Date) => lifeScene('breathe', 0, 1, date, adoptedAt, true);
  assert.equal(on(new Date(adoptedAt)), 'rain');
  assert.equal(on(new Date(2026, 6, 10)), 'cake');
  assert.equal(on(new Date(2026, 11, 25, 23)), 'gifts');
  assert.equal(on(new Date(2026, 9, 31, 19)), 'ghosts');
  assert.equal(on(new Date(2026, 10, 1, 0, 59)), 'snack');
  assert.equal(on(new Date(2026, 10, 1, 1)), 'rain');
});

test('sleepers keep their blanket through celebrations; active tricks keep their own props', () => {
  const christmas = new Date(2026, 11, 25);
  for (const pose of ['dream', 'doze']) assert.equal(lifeScene(pose, 3, 1, christmas, adoptedAt, true), 'blanket');
  assert.equal(lifeScene('juggle', 3, 1, day, adoptedAt, true), undefined);
  assert.equal(lifeScene('peek', 3, 1, day, adoptedAt, true), 'edge');
});

test('one draw opens Arkride inside Arkride and subsequent idle cycles return to normal', () => {
  const pick = (seed: number, turn = 0) => lifeScene('blink', turn, seed, day, adoptedAt, false);
  assert.equal(pick(0), 'recursive');
  assert.notEqual(pick(0, 1), 'recursive');
  assert.deepEqual(new Set([1, 2, 3, 4, 5].map(seed => pick(seed))), new Set(['fish', 'cards', 'fort', 'laptop', 'perch']));
});
