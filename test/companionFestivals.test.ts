import assert from 'node:assert/strict';
import { test } from 'node:test';
import { festivalAt, festivalWindow, type Festival } from '../src/renderer/companionFestivals.ts';

function checkWindow(festival: Festival, year: number, month: number, day: number, duration: number) {
  assert.equal(festivalAt(new Date(year, month, day, 0, 0, 0, -1)), undefined);
  assert.equal(festivalAt(new Date(year, month, day)), festival);
  assert.equal(festivalAt(new Date(year, month, day + duration, 0, 0, 0, -1)), festival);
  assert.equal(festivalAt(new Date(year, month, day + duration)), undefined);
}

test('Halloween and Christmas include seven local days and recur after New Year', () => {
  for (const year of [2026, 2027]) {
    checkWindow('Halloween', year, 9, 25, 7);
    checkWindow('Christmas', year, 11, 20, 7);
    assert.equal(festivalAt(new Date(year, 0, 1)), undefined);
  }
});

test('Lunar New Year follows the Chinese calendar through the Lantern Festival', () => {
  checkWindow('Lunar New Year', 2025, 0, 29, 15);
  checkWindow('Lunar New Year', 2026, 1, 17, 15);
  checkWindow('Lunar New Year', 2028, 0, 26, 15);
});

test('a late evening conjunction still opens the festival at local midnight that day', () => {
  // https://www.hko.gov.hk/en/gts/time/calendar/pdf/files/2027e.pdf
  checkWindow('Lunar New Year', 2027, 1, 6, 15);
});

test('the advertised lunar dates advance after day fifteen, not at Gregorian year rollover', () => {
  const label = (date: Date) => festivalWindow('Lunar New Year', date).replace(/\s*–\s*/g, '–');
  assert.equal(label(new Date(2026, 2, 3, 23, 59)), 'Feb 17–Mar 3, 2026');
  for (const date of [new Date(2026, 2, 4), new Date(2026, 11, 31), new Date(2027, 0, 1), new Date(2027, 1, 20)]) {
    assert.equal(label(date), 'Feb 6–20, 2027');
  }
});
