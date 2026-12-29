import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewTile, type PreviewTile } from '../src/renderer/companionPreviewState.ts';
import { validWebm } from '../src/shared/browserWebm.ts';

const live = { tabId: 42, label: 'Reading', webp: 'UklGRjQAAABXRUJQVlA4ICgAAABwAQCdASoQAAwAAkA8JaACdAFAAAD++ajv/z0z/7l/+tvYzGE0kdgA' };
const replay = { ...live, replay: true };

async function frameCount(tile: PreviewTile) {
  const video = Buffer.from(await tile.video!.arrayBuffer());
  assert.ok(validWebm(video));
  const frame = Buffer.from(live.webp, 'base64').subarray(20);
  let count = 0;
  for (let i = video.indexOf(frame); i !== -1; i = video.indexOf(frame, i + frame.length)) count++;
  return count;
}

test('a replay uses only recent tab frames and does not append the final frame twice', async () => {
  let tile = previewTile(undefined, live, 0);
  tile = previewTile(tile, live, 3000);
  tile = previewTile(tile, live, 3000);
  tile = previewTile(tile, live, 3200);
  const finished = previewTile(tile, replay, 3700);
  assert.equal(await frameCount(finished), 2);
  assert.equal(previewTile(finished, replay, 3800).video, finished.video);
  const restarted = previewTile(finished, live, 4000);
  assert.equal(restarted.video, undefined);
  assert.equal(await frameCount(previewTile(restarted, replay, 4500)), 1);
});

test('a burst of frames stays bounded and a panel opening during replay still gets a video', async () => {
  let tile: PreviewTile | undefined;
  for (let time = 0; time < 100; time++) tile = previewTile(tile, live, time);
  assert.equal(await frameCount(previewTile(tile, replay, 600)), 13);
  assert.equal(await frameCount(previewTile(undefined, replay, 600)), 1);
});
