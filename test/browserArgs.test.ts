import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs } from '../src/extension/args.ts';

test('browser actions keep only their own pointer arguments', () => {
  const click = { action: 'click', ref: 'e2', button: 'right', count: 2 };
  assert.deepEqual(parseArgs({ ...click, toX: 2, deltaY: 20 }), click);
  for (const start of [{ ref: 'e3' }, { x: 1.25, y: 0 }]) {
    const drag = { action: 'drag', ...start, toX: 0, toY: 55.5 };
    assert.deepEqual(parseArgs({ ...drag, button: 'middle', count: 3 }), drag);
  }
  assert.deepEqual(parseArgs({ action: 'forward', tabId: 9, deltaX: 5, button: 'right' }), { action: 'forward', tabId: 9 });
  for (const axes of [{ deltaX: -10 }, { deltaX: 3, deltaY: -2 }, { deltaX: 0, deltaY: 5 }]) {
    const scroll = { action: 'scroll', ...axes };
    assert.deepEqual(parseArgs(scroll), scroll);
  }
});

test('invalid click options, incomplete drags and invalid wheel axes are rejected', () => {
  for (const count of [0, 1.5, 4, '2']) assert.throws(() => parseArgs({ action: 'click', ref: 'e1', count }), /count/);
  assert.throws(() => parseArgs({ action: 'click', ref: 'e1', button: 'back' }), /button/);
  assert.throws(() => parseArgs({ action: 'drag', toX: 1, toY: 2 }), /ref/);
  for (const end of [{ toX: 1 }, { toX: -1, toY: 2 }, { toX: Infinity, toY: 0 }]) assert.throws(() => parseArgs({ action: 'drag', ref: 'e1', ...end }), /toX/);
  for (const axes of [
    { deltaX: 0, deltaY: 0 },
    { deltaX: '10', deltaY: 1 },
    { deltaX: 1, deltaY: NaN },
  ])
    assert.throws(() => parseArgs({ action: 'scroll', ...axes }), /delta/);
});
