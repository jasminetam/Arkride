import assert from 'node:assert/strict';
import { test } from 'node:test';
import { companionBounds, dockedCompanion, sessionBounds } from '../src/main/companionBounds.ts';
import { previewBounds } from '../src/main/companionPreviewBounds.ts';
import { previewGrid } from '../src/shared/companion.ts';

test('the panel flips sides at the left edge and stacks beside the pocket on a negative display', () => {
  const area = { x: -1200, y: 24, width: 1200, height: 800 };
  const pet = companionBounds(area, area, 0).bounds;
  assert.deepEqual(previewBounds(pet, area, 1), { x: -932, y: 75, width: 240, height: 158 });
  const pocket = dockedCompanion(area).bounds;
  assert.deepEqual(previewBounds(pocket, area, 2), { x: -508, y: 500, width: 240, height: 324 });
});

test('cards and sessions leave room above or below without changing the saved position', () => {
  const area = { x: 150, y: -800, width: 764, height: 800 };
  const anchor = { x: 402, y: -260 };
  const cards = companionBounds(anchor, area, 2).bounds;
  const top = previewBounds(cards, area, 3);
  assert.equal(top.y + top.height + 8, cards.y);
  assert.equal(previewGrid(top.width, top.height, 3).scale, 1);
  const narrow = { ...area, width: 680 };
  const session = sessionBounds(narrow, narrow, 'large');
  const below = previewBounds(session, narrow, 2);
  assert.equal(below.y, session.y + session.height + 8);
  assert.deepEqual([below.width, below.height], [488, 158]);
  assert.deepEqual(anchor, { x: 402, y: -260 });
});

test('the renderer can fit every tile in the native panel even after scaling on small displays', () => {
  const area = { x: -510, y: 12, width: 510, height: 640 };
  const pet = dockedCompanion(area).bounds;
  for (const count of [1, 2, 5, 13, 101]) {
    const panel = previewBounds(pet, area, count);
    assert.ok(panel.x >= area.x && panel.y >= area.y);
    assert.ok(panel.x + panel.width <= area.x + area.width && panel.y + panel.height <= area.y + area.height);
    assert.ok(panel.x + panel.width <= pet.x || panel.y + panel.height <= pet.y);
    const { columns, rows, scale } = previewGrid(panel.width, panel.height, count);
    assert.ok(columns * rows >= count && scale > 0);
    assert.ok((columns * 248 - 8) * scale <= panel.width + 1e-9);
    assert.ok((rows * 166 - 8) * scale <= panel.height + 1e-9);
  }
});
