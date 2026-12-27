import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GUEST_SIZE, roamPosition, roamRoute, roamingPet } from '../src/main/companionRoamRoute.ts';

const left = { x: -1920, y: -200, width: 1920, height: 1040 };
const anchor = { x: -260, y: 580 };

test('guests meet at each other’s homes, rotate partners, and each gets to greet the favourite', () => {
  const [homes, visit, reply] = roamRoute(left, anchor, 0);
  for (const host of [0, 2]) {
    assert.deepEqual(visit![host], homes![host]);
    assert.deepEqual(reply![host + 1], homes![host + 1]);
    for (const pair of [visit!, reply!]) {
      assert.equal(pair[host]!.y, pair[host + 1]!.y);
      assert.equal(pair[host + 1]!.x - pair[host]!.x, GUEST_SIZE);
    }
  }
  const callers = new Set<number>();
  const partners = new Set<number>();
  for (let round = 0; round < 4; round++) {
    const route = roamRoute(left, anchor, round);
    const pair = route[1]!;
    partners.add(pair.findIndex((point, i) => i > 0 && point.y === pair[0]!.y && Math.abs(point.x - pair[0]!.x) === GUEST_SIZE));
    const guests = route.at(-1)!;
    guests.forEach((point, index) => {
      if (point.y + GUEST_SIZE === anchor.y + 248 && Math.abs(point.x + GUEST_SIZE / 2 - (anchor.x + 130)) === GUEST_SIZE) callers.add(index);
    });
  }
  assert.deepEqual(partners, new Set([1, 2, 3]));
  assert.deepEqual(callers, new Set([0, 1, 2, 3]));
});

test('every eased leg stays inside its display, including negative origins, tiny displays and top corners', () => {
  for (const area of [left, { x: 100, y: 90, width: 300, height: 310 }, { x: -2000, y: 20, width: 96, height: 96 }]) {
    const home = { x: area.x, y: area.y };
    const circuit = [0, 1, 2].flatMap(round => roamRoute(area, home, round));
    for (const [index, stop] of circuit.entries()) {
      const prev = circuit.at(index - 1)!;
      stop.forEach((to, guest) => {
        const from = prev[guest]!;
        assert.deepEqual(roamPosition(from, to, 0), from);
        assert.deepEqual(roamPosition(from, to, 1), to);
        for (const t of [0, 0.1, 0.5, 0.9, 1]) {
          const { x, y } = roamPosition(from, to, t);
          assert.ok(x >= area.x && x + GUEST_SIZE <= area.x + area.width);
          assert.ok(y >= area.y && y + GUEST_SIZE <= area.y + area.height);
        }
      });
    }
    assert.deepEqual(home, { x: area.x, y: area.y });
  }
});

test('a guest query can only be built from known pet names', () => {
  for (const name of ['orange', 'mint', 'gold', 'purple', 'blue']) assert.ok(roamingPet(name));
  for (const value of [null, undefined, 1, ['blue'], {}, '', 'constructor', 'mint#visit', 'Orange']) assert.ok(!roamingPet(value));
});
