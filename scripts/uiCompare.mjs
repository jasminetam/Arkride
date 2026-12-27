import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2] ?? 'ui-results';
const states = ['home', 'narrow', 'settings', 'collapsed', 'expanded', 'missions'];
const tolerance = 1; // CSS pixels

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

function load(platform) {
  const file = join(directory, `${platform}.json`);
  let report;
  try {
    report = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    fail(`${file}: ${error.message}`);
    return;
  }
  if (report?.platform !== platform) fail(`${file}: expected platform ${platform}, got ${report?.platform}`);
  for (const name of states) {
    const state = report?.states?.[name];
    const label = `${platform}.${name}`;
    if (!state) {
      fail(`${label}: missing state`);
      continue;
    }
    const expected = { width: name === 'home' ? 1180 : 860, height: 720, sidebarVisible: name !== 'collapsed' };
    for (const [key, value] of Object.entries(expected)) {
      if (state[key] !== value) fail(`${label}.${key}: expected ${value}, got ${state[key]}`);
    }
    if (!expected.sidebarVisible && (!Number.isFinite(state.toggleRight) || state.toggleRight <= 0 || state.toggleRight > expected.width)) {
      fail(`${label}.toggleRight: expected a position inside the viewport, got ${state.toggleRight}`);
    }
    if (expected.sidebarVisible && state.toggleRight > state.stageLeft + tolerance) {
      fail(`${label}: toggleRight ${state.toggleRight} overflows stageLeft ${state.stageLeft}`);
    }
  }
  return report?.states;
}

const windows = load('win32');
const mac = load('darwin');
for (const name of states) {
  if (!windows?.[name] || !mac?.[name]) continue;
  // The collapsed brand and toggle move together to clear native window controls.
  const toggle = name === 'collapsed' ? 'toggleGap' : 'toggleRight';
  for (const key of ['stageLeft', toggle, 'background', 'color', 'fontSize']) {
    const a = windows[name][key];
    const b = mac[name][key];
    const geometry = key === 'stageLeft' || key === toggle;
    const matches = geometry ? Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tolerance : typeof a === 'string' && a.length > 0 && a === b;
    if (!matches) fail(`${name}.${key}: win32=${a}, darwin=${b} (expected ${geometry ? 'within 1 CSS px' : 'identical styles'})`);
  }
}
if (!process.exitCode) console.log(`Windows and macOS UI matched in all ${states.length} states.`);
