import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CompanionPreviewQueue } from '../src/main/companionPreviewQueue.ts';
import type { BrowserPreview } from '../src/shared/browserPreview.ts';

const frame = { tabId: 7, label: 'Browsing', webp: 'sample', capturedAt: -1 };

test('a short action ending before panel startup keeps the last 13 timed frames and one replay marker', () => {
  const queue = new CompanionPreviewQueue();
  for (let i = 0; i < 15; i++) queue.update(7, { ...frame, webp: String(i) }, i * 150);
  queue.update(7, { ...frame, webp: '14', replay: true }, 2600);
  const received: (BrowserPreview | null)[] = [];
  queue.connect((_id, item) => received.push(item));
  assert.deepEqual(
    received.slice(0, 13).map(item => item?.capturedAt),
    Array.from({ length: 13 }, (_, i) => (i + 2) * 150),
  );
  assert.deepEqual(received.slice(13), [{ ...frame, webp: '14', replay: true, capturedAt: 2600 }]);
  queue.update(7, null);
  queue.update(7, frame, 3000);
  assert.deepEqual(received.slice(14), [null, { ...frame, capturedAt: 3000 }]);
});

test('slow, removed and destroyed tabs do not leak stale frames into the next panel', () => {
  const queue = new CompanionPreviewQueue();
  queue.update(7, frame, 0);
  queue.update(8, { ...frame, tabId: 8 }, 100);
  queue.update(7, frame, 2001);
  queue.update(8, null);
  const times: (number | undefined)[] = [];
  const record = (_id: number, item: BrowserPreview | null) => times.push(item?.capturedAt);
  queue.connect(record);
  assert.deepEqual(times, [2001]);
  queue.clear();
  queue.update(7, frame, 2100);
  queue.clear();
  queue.connect(record);
  assert.deepEqual(times, [2001]);
});
