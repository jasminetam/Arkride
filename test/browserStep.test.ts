import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserStep } from '../src/renderer/browserStep.ts';

test('browser steps show a located target only after success, without the resulting address', () => {
  const args = { action: 'click', ref: 'e5' };
  const output = 'Clicked e5 button "Save and restart". Now at https://example.test/private';
  assert.equal(browserStep({ args, output, status: 'running' }), 'Clicking');
  assert.equal(browserStep({ args, output, status: 'done' }), 'Clicked “Save and restart”');
  assert.equal(browserStep({ args, output, status: 'error' }), 'Clicking');
  assert.equal(browserStep({ args: { action: 'hover' }, output: 'Moved the mouse to e4 link "https://example.test". Now at https://example.test', status: 'done' }), 'Hovered');
});

test('partial arguments, entered values and arbitrary output never become browser step labels', () => {
  const output = 'Clicked e5 button "private". Now at https://example.test';
  assert.equal(browserStep({ args: null, output, status: 'running' }), 'Browser tab');
  assert.equal(browserStep({ args: { action: 'type', text: 'private' }, output, status: 'done' }), 'Typed');
  assert.equal(browserStep({ args: { action: 'navigate', url: 'https://example.test' }, output, status: 'running' }), 'Navigating');
});
