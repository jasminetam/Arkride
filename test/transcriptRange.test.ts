import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialStart, transcriptStart } from '../src/renderer/transcriptRange.ts';
import { itemKeys } from '../src/shared/itemKeys.ts';
import type { Item } from '../src/shared/types.ts';

const history: Item[] = Array.from({ length: 175 }, () => ({ kind: 'text', text: 'Same reply' }));
history.splice(105, 0, { kind: 'thinking', text: '  ' }, { kind: 'text', text: '' });
const keys = itemKeys(history);

test('paging counts only visible messages and reaches the start without losing repeated replies', () => {
  const last = transcriptStart(history);
  assert.equal(keys[last], `${keys[0]}:95`);
  const previous = transcriptStart(history, last);
  assert.equal(previous, 15);
  assert.equal(transcriptStart(history, previous), 0);
  assert.equal(transcriptStart([]), 0);
});

test('a remembered item or source outside the tail is included with preceding context', () => {
  assert.equal(initialStart(history, keys, keys[90]), 11);
  assert.equal(initialStart(history, keys, keys[0]), 0);
  assert.equal(initialStart(history, keys, 'gone'), transcriptStart(history));
});
