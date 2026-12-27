import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseArgs } from '../src/extension/args.ts';

test('DOM actions keep the intended frame and reject ambiguous targets', () => {
  const target = { selector: '#name', frame: 'editor' };
  for (const action of ['focus', 'check', 'uncheck', 'highlight', 'scrollIntoView', 'click', 'hover']) {
    assert.deepEqual(parseArgs({ action, ...target }), { action, ...target });
    assert.throws(() => parseArgs({ action }), /ref/);
    assert.throws(() => parseArgs({ action, ...target, ref: 'e1' }), /selector/);
  }
  assert.deepEqual(parseArgs({ action: 'fill', ...target, text: '' }), { action: 'fill', ...target, text: '' });
  assert.throws(() => parseArgs({ action: 'fill', ref: 'e3' }), /text/);
  assert.throws(() => parseArgs({ action: 'click', ...target, x: 3, y: 4 }), /selector/);
  assert.throws(() => parseArgs({ action: 'type', frame: 'editor', text: 'abc' }), /selector/);
  assert.deepEqual(parseArgs({ action: 'pushState', url: '?page=2' }), { action: 'pushState', url: '?page=2' });
  assert.throws(() => parseArgs({ action: 'pushState', url: 'javascript:void(0)' }), /url/);
});

test('frame IDs target only frame-aware actions and never fall back to the top page', () => {
  const frame = 'frame:42';
  for (const action of ['focus', 'check', 'uncheck', 'highlight', 'scrollIntoView', 'fill']) {
    const args = { action, frame, ref: 'e2', ...(action === 'fill' ? { text: '' } : {}) };
    assert.deepEqual(parseArgs(args), args);
  }
  assert.equal(parseArgs({ action: 'read', frame }).frame, frame);
  assert.equal(parseArgs({ action: 'inspect', frame, selector: 'main' }).frame, frame);
  assert.equal(parseArgs({ action: 'wait', frame, text: 'Ready' }).frame, frame);
  for (const invalid of ['frame:', 'frame:0', 'frame:-1', 'frame:1.5', 'frame:9007199254740992']) assert.throws(() => parseArgs({ action: 'read', frame: invalid }), /frame/);
  for (const action of ['click', 'select', 'screenshot', 'pdf', 'navigate']) assert.throws(() => parseArgs({ action, frame, selector: 'button', text: 'A' }), /frame/);
});

test('download waits are bounded and exports cannot take a caller-supplied destination', () => {
  const wait = { action: 'waitForDownload', tabId: 21, timeout: 15000 };
  assert.deepEqual(parseArgs(wait), wait);
  for (const timeout of [0, 1.5, 15001, '100']) assert.throws(() => parseArgs({ ...wait, timeout }), /timeout/);
  for (const action of ['pdf', 'profileStart', 'profileStop', 'traceStart', 'traceStop', 'harStart', 'harStop', 'downloads']) {
    assert.deepEqual(parseArgs({ action, tabId: 21, path: 'private.txt', url: 'https://example.test', timeout: 20 }), { action, tabId: 21 });
  }
});

test('WebMCP calls require an explicit confirmation, named tool and argument object', () => {
  const call = { action: 'webmcpInvoke', name: 'lookup', arguments: { query: 'Ada' }, confirm: true };
  assert.deepEqual(parseArgs(call), call);
  for (const confirm of [undefined, false, 'true', 1]) assert.throws(() => parseArgs({ ...call, confirm }), /confirm/);
  for (const value of [undefined, null, [], 'query']) assert.throws(() => parseArgs({ ...call, arguments: value }), /arguments/);
  assert.throws(() => parseArgs({ ...call, name: ' ' }), /name/);
  for (const action of ['webmcpList', 'webmcpEvents', 'recordStart', 'recordRestart', 'recording', 'recordStop']) assert.deepEqual(parseArgs({ ...call, action }), { action });
});

test('React inspection requires a positive node ID, never a DOM ref', () => {
  const args = { action: 'reactInspect', nodeId: 1 };
  assert.deepEqual(parseArgs({ ...args, ref: 'e2' }), args);
  for (const nodeId of [undefined, '1', 0, -1, 1.5, Infinity]) assert.throws(() => parseArgs({ ...args, nodeId }), /nodeId/);
});

test('inspection only passes an attribute name for attr', () => {
  assert.deepEqual(parseArgs({ action: 'inspect', name: 'ignored' }), { action: 'inspect', field: 'text' });
  const attr = { action: 'inspect', selector: 'a', field: 'attr', name: 'href' };
  assert.deepEqual(parseArgs(attr), attr);
  assert.throws(() => parseArgs({ ...attr, name: ' ' }), /name/);
  assert.throws(() => parseArgs({ ...attr, field: 'unknown' }), /field/);
});

test('wait accepts one state or substring condition with a bounded timeout', () => {
  for (const condition of [{ text: 'Ready', frame: 'child' }, { url: '/done' }, { selector: '.busy', state: 'detached' }]) {
    const args = { action: 'wait', ...condition, timeout: 500 };
    assert.deepEqual(parseArgs(args), args);
  }
  assert.equal(parseArgs({ action: 'wait', ref: 'e2' }).state, 'visible');
  for (const condition of [{}, { text: '' }, { text: 'a', url: '/b' }, { selector: 'main', text: 'a' }, { url: '/b', state: 'hidden' }, { ref: 'e1', state: 'ready' }])
    assert.throws(() => parseArgs({ action: 'wait', ...condition }), /state|text|target/);
  for (const timeout of [0, 1.5, 15001, Infinity]) assert.throws(() => parseArgs({ action: 'wait', text: 'ready', timeout }), /timeout/);
});

test('capture and viewport options do not silently widen the requested area', () => {
  const capture = { action: 'screenshot', selector: 'main', format: 'jpeg', quality: 0 };
  assert.deepEqual(parseArgs(capture), capture);
  for (const extra of [{ fullPage: true }, { frame: 'child' }, { format: 'png' }, { quality: 101 }, { quality: -1 }])
    assert.throws(() => parseArgs({ ...capture, ...extra }), /fullPage|frame|quality/);
  const viewport = { action: 'emulate', width: 360, height: 800 };
  assert.deepEqual(parseArgs(viewport), viewport);
  assert.deepEqual(parseArgs({ action: 'emulate', reset: true }), { action: 'emulate', reset: true });
  for (const extra of [{ width: 0 }, { height: 0.5 }, { reset: true }]) assert.throws(() => parseArgs({ ...viewport, ...extra }), /width|height|reset/);
});

test('held inputs require valid keys, buttons and complete coordinates', () => {
  for (const action of ['keyDown', 'keyUp']) {
    assert.throws(() => parseArgs({ action }), /key/);
    assert.deepEqual(parseArgs({ action, key: 'Shift' }), { action, key: 'Shift' });
  }
  for (const action of ['mouseDown', 'mouseUp']) {
    assert.throws(() => parseArgs({ action, button: 'back' }), /button/);
    assert.throws(() => parseArgs({ action, x: 0 }), /x and y/);
    const args = { action, button: 'middle', x: 0, y: 10 };
    assert.deepEqual(parseArgs({ ...args, count: 3 }), args);
  }
});
