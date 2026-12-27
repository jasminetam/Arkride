import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { imageExtension, readImage } from '../src/main/image.ts';

test('pictures read from the project keep their format when saved', async t => {
  const project = await mkdtemp(join(tmpdir(), 'arkride-image-'));
  t.after(() => rm(project, { recursive: true, force: true }));
  const formats = { png: 'png', jpg: 'jpg', JPEG: 'jpg', gif: 'gif', webp: 'webp' };
  for (const [extension, expected] of Object.entries(formats)) {
    const file = `picture.${extension}`;
    await writeFile(join(project, file), Buffer.alloc(extension.length, 255));
    assert.equal(imageExtension(await readImage(file, project, [])), expected);
  }
});

test('only supported image data URLs with canonical base64 can be saved', () => {
  for (const src of [null, {}, 'file:///a.png', 'https://example.com/a.png', 'data:image/svg+xml;base64,AAAA', 'data:image/jpg;base64,AAAA', 'data:image/png,AAAA']) {
    assert.equal(imageExtension(src), undefined);
  }
  for (const data of ['', 'AAA', 'A===', 'AB==', 'AAB=', 'AA==AAAA', 'AAA\n', 'AA A', 'AA-_']) {
    assert.equal(imageExtension(`data:image/png;base64,${data}`), undefined, data);
  }
});

test('the 10 MB limit counts decoded bytes even when the encoded lengths match', () => {
  const prefix = `data:image/png;base64,${'AAAA'.repeat(Math.floor((10 * 1024 * 1024) / 3))}`;
  assert.equal(imageExtension(`${prefix}AA==`), 'png');
  assert.equal(imageExtension(`${prefix}AAA=`), undefined);
});
