import assert from 'node:assert/strict';
import { test } from 'node:test';
import { villageClimate } from '../src/renderer/villageScenery.ts';

test('village light changes at local dawn, daytime, dusk and night boundaries', () => {
  for (const [hour, before, after] of [
    [5, 'Night', 'Dawn'],
    [8, 'Dawn', 'Day'],
    [17, 'Day', 'Dusk'],
    [20, 'Dusk', 'Night'],
  ] as const) {
    assert.equal(villageClimate(new Date(2028, 1, 29, hour, -1), 'Clear', false).phase, before);
    assert.equal(villageClimate(new Date(2028, 1, 29, hour), 'Clear', false).phase, after);
  }
});

test('meteorological seasons turn at local midnight, including after leap day', () => {
  for (const [month, before, after] of [
    [2, 'Winter', 'Spring'],
    [5, 'Spring', 'Summer'],
    [8, 'Summer', 'Autumn'],
    [11, 'Autumn', 'Winter'],
    [12, 'Winter', 'Winter'],
  ] as const) {
    assert.equal(villageClimate(new Date(2028, month, 1, 0, -1), 'Auto', false).season, before);
    assert.equal(villageClimate(new Date(2028, month, 1), 'Auto', false).season, after);
  }
});

test('simulated weather varies by hour and date, with automatic snow only in winter', () => {
  function forecast(month: number, day: number) {
    return Array.from({ length: 24 }, (_, hour) => villageClimate(new Date(2028, month, day, hour), 'Auto', false).weather);
  }
  const winter = forecast(0, 3);
  assert.deepEqual(winter, forecast(0, 3));
  assert.notDeepEqual(winter, forecast(0, 4));
  assert.deepEqual(new Set(winter), new Set(['Clear', 'Cloudy', 'Snow']));
  assert.deepEqual(new Set(forecast(6, 3)), new Set(['Clear', 'Cloudy', 'Rain']));
});

test('Rainy day overrides automatic weather but never a manual choice', () => {
  const date = new Date(2028, 6, 10, 12);
  assert.equal(villageClimate(date, 'Auto', true).weather, 'Rain');
  for (const weather of ['Clear', 'Cloudy', 'Snow', 'Rain'] as const) {
    assert.equal(villageClimate(date, weather, true).weather, weather);
  }
});
