import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { BrowserWindow } from 'electron';
import { captureBehindWindow } from '../src/main/capture.ts';

function captureWindow(fullScreen = true) {
  const actions: string[] = [];
  const events = new EventEmitter();
  let closed = false;
  events.once('closed', () => {
    closed = true;
  });
  const window = Object.assign(events, {
    isDestroyed: () => closed,
    isFullScreen: () => fullScreen,
    setFullScreen: (enabled: boolean) => actions.push(enabled ? 'enter' : 'leave'),
    hide: () => actions.push('hide'),
    show: () => actions.push('show'),
    focus: () => actions.push('focus'),
  });
  return { window: window as unknown as BrowserWindow, actions, events };
}

test('Mac capture waits for the Space to close and restores full screen even on permission failure', async () => {
  const { window, actions, events } = captureWindow();
  const shot = captureBehindWindow(window, true, async () => {
    actions.push('capture');
    throw new Error('permission denied');
  });
  assert.deepEqual(actions, ['leave']);
  events.emit('leave-full-screen');
  await assert.rejects(shot, /permission denied/);
  assert.deepEqual(actions, ['leave', 'hide', 'capture', 'show', 'focus', 'enter']);
});

test('closing during the Mac transition cancels capture without reopening the window', async () => {
  const { window, actions, events } = captureWindow();
  const shot = captureBehindWindow(window, true, async () => assert.fail('captured after close'));
  events.emit('closed');
  await assert.rejects(shot, /window closed/);
  assert.deepEqual(actions, ['leave']);
});

test('Windows full screen and windowed Mac capture do not switch Spaces', async () => {
  for (const mac of [false, true]) {
    const { window, actions } = captureWindow(!mac);
    const image = await captureBehindWindow(window, mac, async () => {
      actions.push('capture');
      return 'picture';
    });
    assert.equal(image, 'picture');
    assert.deepEqual(actions, ['hide', 'capture', 'show', 'focus']);
  }
});
