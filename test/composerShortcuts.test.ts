import assert from 'node:assert/strict';
import { test } from 'node:test';
import { composerShortcut } from '../src/renderer/composerShortcuts.ts';

const cmd = { metaKey: true, ctrlKey: false, shiftKey: false, altKey: false };
const ctrl = { ...cmd, metaKey: false, ctrlKey: true };

test('Command queues and attaches only on Mac, leaving Quit and editing alone', () => {
  assert.equal(composerShortcut({ ...cmd, key: 'Enter' }, true), 'queue');
  assert.equal(composerShortcut({ ...cmd, key: 'u' }, true), 'attach');
  for (const key of ['q', 'Q', 'z', 'v']) assert.equal(composerShortcut({ ...cmd, key }, true), undefined);
  for (const key of ['Enter', 'u']) assert.equal(composerShortcut({ ...cmd, key }, false), undefined);
  assert.equal(composerShortcut({ ...cmd, key: 'u', shiftKey: true }, true), undefined);
  assert.equal(composerShortcut({ ...cmd, key: 'Enter', altKey: true }, true), undefined);
});

test('Control shortcuts still work on both platforms', () => {
  for (const mac of [true, false]) {
    assert.equal(composerShortcut({ ...ctrl, key: 'Enter' }, mac), 'queue');
    assert.equal(composerShortcut({ ...ctrl, key: 'q' }, mac), 'queue');
    assert.equal(composerShortcut({ ...ctrl, key: 'U' }, mac), 'attach');
    assert.equal(composerShortcut({ ...ctrl, key: 'Enter', ctrlKey: false }, mac), undefined);
  }
});
