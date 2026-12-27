import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companionBounds, movedCompanion } from '../src/main/companionBounds.ts';

const left = { x: -1920, y: -200, width: 1920, height: 1040 };
const narrow = { x: 0, y: 40, width: 400, height: 900 };

test('the first card grows left and the second right without moving the pet', () => {
  const position = { x: -900, y: -100 };
  assert.deepEqual(companionBounds(position, left, 1).bounds, { x: -1152, y: -100, width: 512, height: 260 });
  assert.deepEqual(companionBounds(position, left, 2).bounds, { x: -1152, y: -100, width: 764, height: 260 });
});

test('a row clamped against either edge shrinks back to the saved square without drift', () => {
  for (const x of [-1920, -260]) {
    const position = { x, y: 580 };
    const full = companionBounds(position, left, 2);
    assert.equal(full.bounds.x, x === -1920 ? -1920 : -764);
    const smaller = companionBounds(full.anchor, left, 1);
    assert.deepEqual(companionBounds(smaller.anchor, left, 0).bounds, { ...position, width: 260, height: 260 });
  }
});

test('cards share the available width down to 180 each, then stack above the pet', () => {
  const position = { x: 100, y: 300 };
  for (const count of [1, 2]) {
    const width = 260 + count * 180;
    assert.deepEqual(companionBounds(position, { ...narrow, width }, count).bounds, { x: 0, y: 300, width, height: 260 });
    const extra = count * 76;
    assert.deepEqual(companionBounds(position, { ...narrow, width: width - 1 }, count).bounds, { x: 100, y: 300 - extra, width: 260, height: 260 + extra });
  }
});

test('dragging from the visible pet after a right-edge clamp saves only the square', () => {
  const { bounds } = companionBounds({ x: -260, y: 0 }, left, 2);
  const moved = movedCompanion(bounds, -20, 10, left, 2);
  assert.deepEqual(moved.anchor, { x: -532, y: 10 });
  assert.deepEqual(moved.bounds, { x: -784, y: 10, width: 764, height: 260 });
  const stopped = movedCompanion(moved.bounds, 100, 900, left, 2);
  assert.deepEqual(stopped.anchor, { x: -512, y: 580 });
  assert.deepEqual(companionBounds(stopped.anchor, left, 2), stopped);
});

test('a top-clamped stack restores its anchor unless dragged from the visible pet', () => {
  const position = { x: 40, y: 60 };
  const full = companionBounds(position, narrow, 2);
  assert.equal(full.bounds.y, 40);
  assert.deepEqual(companionBounds(full.anchor, narrow, 0).bounds, { ...position, width: 260, height: 260 });
  const moved = movedCompanion(full.bounds, 10, 20, narrow, 2);
  assert.deepEqual(moved.anchor, { x: 50, y: 212 });
  assert.equal(moved.bounds.y, 60);
});

test('dragging between displays converts the stage offset between a row and a stack', () => {
  const { bounds } = companionBounds({ x: -600, y: 300 }, left, 2);
  const across = movedCompanion(bounds, 650, 0, narrow, 2);
  assert.deepEqual(across.bounds, { x: 50, y: 148, width: 260, height: 412 });
  const back = movedCompanion(across.bounds, -650, 0, left, 2);
  assert.deepEqual(back.bounds, bounds);
  assert.deepEqual(back.anchor, { x: -600, y: 300 });
});
