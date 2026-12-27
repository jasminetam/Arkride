import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

function report(platform: string) {
  const narrow = { width: 860, height: 720, sidebarVisible: true, stageLeft: 188, toggleRight: 180, background: 'rgb(0, 0, 0)', color: 'rgb(255, 255, 255)', fontSize: '14px' };
  const home = { ...narrow, width: 1180, stageLeft: 216, toggleRight: 208 };
  const collapsed = { ...narrow, sidebarVisible: false, stageLeft: 0, toggleRight: 129.36, toggleGap: 8 };
  return { platform, states: { home, narrow, settings: { ...narrow }, collapsed, expanded: { ...narrow }, missions: { ...narrow } } };
}

function compare(windows: object, mac: object) {
  const folder = mkdtempSync(join(tmpdir(), 'arkride-ui-'));
  try {
    writeFileSync(join(folder, 'win32.json'), JSON.stringify(windows));
    writeFileSync(join(folder, 'darwin.json'), JSON.stringify(mac));
    return spawnSync(process.execPath, ['scripts/uiCompare.mjs', folder], { encoding: 'utf8' });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

test('UI comparison allows one CSS pixel and platform-specific collapsed toggle positions', () => {
  const mac = report('darwin');
  mac.states.collapsed.toggleRight = 216.23;
  mac.states.collapsed.toggleGap++;
  mac.states.narrow.stageLeft++;
  mac.states.expanded.toggleRight--;
  const result = compare(report('win32'), mac);
  assert.equal(result.status, 0, result.stderr);
});

test('UI comparison reports narrow sidebar and style differences and missing states together', () => {
  const mac = report('darwin');
  mac.states.narrow.stageLeft = 216;
  mac.states.settings.color = 'rgb(254, 255, 255)';
  mac.states.collapsed.toggleGap += 2;
  const { missions, ...states } = mac.states;
  const result = compare(report('win32'), { platform: mac.platform, states });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /narrow.stageLeft: win32=188, darwin=216/);
  assert.match(result.stderr, /settings.color/);
  assert.match(result.stderr, /collapsed.toggleGap/);
  assert.match(result.stderr, /darwin.missions: missing state/);
});

test('identical reports still fail on toggle overflow, wrong window size or incorrect sidebar visibility', () => {
  const windows = report('win32');
  windows.states.narrow.toggleRight = 216;
  windows.states.collapsed.toggleRight = 861;
  windows.states.home.width = 860;
  windows.states.expanded.sidebarVisible = false;
  const result = compare(windows, { ...windows, platform: 'darwin' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /narrow: toggleRight 216 overflows stageLeft 188/);
  assert.match(result.stderr, /collapsed.toggleRight/);
  assert.match(result.stderr, /home.width/);
  assert.match(result.stderr, /expanded.sidebarVisible/);
});
