const { app } = require('electron');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');

const platform = process.platform;
// Zoomed out so the window fits a small display, such as a CI runner's; CSS sizes stay as named.
const zoom = 0.75;
const output = resolve(process.env.ARKRIDE_UI_OUTPUT || 'ui-results');

// Start with a clean environment before Chromium opens the profile. Only remove it after Electron releases its locks.
function launch(transcript = false) {
  assert.ok(platform === 'win32' || platform === 'darwin', 'UI capture requires Windows or macOS');
  mkdirSync(output, { recursive: true });
  const home = mkdtempSync(join(tmpdir(), 'arkride-ui-'));
  try {
    const data = join(home, 'data');
    mkdirSync(data);
    // A configured, absent executable bypasses automatic discovery, including Homebrew outside PATH.
    const settings = {
      ompPath: './offline/omp',
      maxWorkers: 1,
      defaults: { planner: { model: '', thinking: '' }, workers: [], approval: 'yolo' },
      webui: { url: '', model: '', toolIds: [], knowledgeIds: [], webSearch: false, approval: 'ask' },
    };
    const projects = [];
    const sessions = [];
    if (transcript) {
      const sessionFile = join(data, 'example.jsonl');
      const messages = Array.from({ length: 40 }, (_, i) =>
        JSON.stringify({ type: 'message', id: String(i), parentId: i ? String(i - 1) : null, message: { role: 'user', content: `Review sample ${i + 1}` } }),
      );
      writeFileSync(sessionFile, messages.join('\n'));
      projects.push({ id: 'example', name: 'Example', path: home });
      sessions.push({ ...settings.defaults, id: 'review', projectId: 'example', title: 'Sample review', updatedAt: 1, assistants: [], sessionFile });
    }
    writeFileSync(join(data, 'arkride.json'), JSON.stringify({ projects, sessions, settings, webuiKey: '' }));
    const system = platform === 'win32' ? { SystemRoot: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32') } : { PATH: '/usr/bin:/bin', SHELL: '/bin/sh' };
    const result = spawnSync(process.execPath, [__filename, '--capture-child', ...(transcript ? ['--transcript'] : [])], {
      cwd: home,
      stdio: 'inherit',
      env: { ...system, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, TMPDIR: home, TEMP: home, TMP: home, ARKRIDE_DATA: data, ARKRIDE_UI_OUTPUT: output },
    });
    if (result.error) throw result.error;
    return result.status ?? 1;
  } finally {
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
}

async function capture(window) {
  const contents = window.webContents;
  const run = source => contents.executeJavaScript(source);
  const wait = condition => {
    console.log(`Waiting for ${condition}`);
    return run(`new Promise(resolve => {
      function check() {
        if (${condition}) resolve(true);
        else requestAnimationFrame(check);
      }
      check();
    })`);
  };
  const click = async (selector, label) => {
    const button = `Array.from(document.querySelectorAll('${selector}')).find(b => (b.ariaLabel || b.textContent.trim()) === '${label}')`;
    await wait(`${button}?.checkVisibility()`);
    await run(`${button}.click()`);
  };
  const states = {};
  async function shot(name, width = 860) {
    console.log(`Capturing ${platform}-${name}`);
    if (name === 'home' || name === 'narrow') window.setContentSize(width * zoom, 720 * zoom, false);
    await wait(`innerWidth === ${width} && innerHeight === 720`);
    const state = await run(`(async () => {
      await document.fonts.ready;
      const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
      await frame();
      await Promise.allSettled(document.getAnimations().filter(a => a.effect.getComputedTiming().endTime < Infinity).map(a => a.finished));
      await frame();
      const style = getComputedStyle(document.body);
      const toggle = document.querySelector('.sidebar-toggle').getBoundingClientRect();
      return {
        width: innerWidth, height: innerHeight,
        sidebarVisible: document.querySelector('.sidebar')?.checkVisibility() ?? false,
        stageLeft: document.querySelector('.stage').getBoundingClientRect().left,
        toggleRight: toggle.right,
        ...(${name === 'collapsed'} && { toggleGap: toggle.left - document.querySelector('.brand').getBoundingClientRect().right }),
        background: style.backgroundColor, color: style.color, fontSize: style.fontSize
      };
    })()`);
    assert.equal(state.sidebarVisible, name !== 'collapsed', `${name}: unexpected sidebar visibility`);
    assert.equal(state.width, width);
    assert.equal(state.height, 720);
    states[name] = state;
    const image = await contents.capturePage();
    assert.ok(!image.isEmpty(), `${name}: empty screenshot`);
    writeFileSync(join(output, `${platform}-${name}.png`), image.toPNG());
  }
  async function toggle(visible) {
    window.focus();
    contents.focus();
    const modifiers = [platform === 'darwin' ? 'meta' : 'control'];
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode: 'B', modifiers });
    await wait(`document.querySelector('.sidebar-toggle[aria-label^="${visible ? 'Hide' : 'Show'} sidebar"]') && !!document.querySelector('.sidebar') === ${visible}`);
  }

  // The app's smallest window is larger than the zoomed one.
  window.setMinimumSize(0, 0);
  contents.setZoomFactor(zoom);
  const transcript = process.argv.includes('--transcript');
  if (transcript) {
    window.setContentSize(860 * zoom, 720 * zoom, false);
    await wait(`innerWidth === 860 && innerHeight === 720`);
  }
  await click('.onboarding button.link', 'Skip for now');
  await wait(`document.querySelector('.stage') && document.querySelector('.sidebar')`);
  if (transcript) {
    // Startup opens the latest session. Let it finish before interacting with the transcript.
    await wait(`document.querySelectorAll('.transcript .user').length === 40`);
    const end = `box.scrollHeight - box.scrollTop - box.clientHeight < 1`;
    const button = `box.querySelector('.scroll-newest')`;
    await run(`void (window.box = document.querySelector('.transcript'))`);
    await wait(`box.scrollTop > 0 && ${end}`);
    assert.equal(await run(`!!${button}?.checkVisibility()`), false);
    await run(`box.scrollTop -= 400`);
    await wait(`${button}?.checkVisibility()`);
    assert.equal(await run(`${button}.title`), 'Scroll to newest');
    await run(`${button}.click()`);
    await wait(`${end} && !${button}?.checkVisibility()`);
    // Revealing an earlier message holds that row in place until the user takes over.
    await run(`document.dispatchEvent(new CustomEvent('reveal-message', { detail: box.querySelector('.user').id.slice('origin-'.length) }))`);
    await wait(`${button}?.checkVisibility()`);
    await run(`${button}.click()`);
    await wait(`${end} && !${button}?.checkVisibility()`);
    const height = await run(`box.scrollHeight`);
    await run(`box.firstElementChild.style.rowGap = '18px'`);
    await wait(`box.scrollHeight > ${height} && ${end}`);
    // Replies that arrive while reading further up are counted on the button; other items are not.
    await run(`box.scrollTop -= 400`);
    await wait(`${button}?.checkVisibility()`);
    const session = await run(`window.arkride.call('openSession', 'review')`);
    const arrived = [
      { kind: 'text', text: 'First new reply' },
      { kind: 'notice', level: 'info', text: 'Not a reply' },
      { kind: 'text', text: 'Second new reply' },
    ];
    contents.send('push', { type: 'session', id: 'review', state: session, agents: { main: { length: 43, items: arrived.map((item, i) => [40 + i, item]) } } });
    await wait(`box.textContent.includes('Second new reply')`);
    await run(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
    writeFileSync(join(output, `${platform}-unread.png`), (await contents.capturePage()).toPNG());
    await wait(`${button}.textContent === '2'`);
    await run(`${button}.click()`);
    await wait(`${end} && !${button}?.checkVisibility()`);
    await run(`box.scrollTop -= 400`);
    await wait(`${button}?.checkVisibility() && ${button}.textContent === ''`);
    return;
  }
  await shot('home', 1180);
  await shot('narrow');
  await click('.sidebar button', 'Settings');
  await wait(`document.querySelector('dialog.settings[open] #settings-title')`);
  await shot('settings');
  await click('dialog.settings[open] footer button', 'Cancel');
  await wait(`!document.querySelector('dialog.settings')`);
  await toggle(false);
  await shot('collapsed');
  await toggle(true);
  await shot('expanded');
  await click('button.missions-open', 'Missions');
  await wait(`document.querySelector('dialog.missions[open] .mission-body')`);
  await shot('missions');
  writeFileSync(join(output, `${platform}.json`), JSON.stringify({ platform, states }, null, 2) + '\n');
}

function fail(error) {
  console.error(error);
  app.exit(1);
}

try {
  if (process.argv.includes('--capture-child')) {
    app.setPath('home', process.env.HOME);
    app.setPath('appData', process.env.HOME);
    app.setPath('sessionData', process.env.ARKRIDE_DATA);
    if (platform === 'win32') app.commandLine.appendSwitch('force-device-scale-factor', '1');
    setTimeout(() => fail(new Error('Timed out waiting for Arkride UI capture')), 30000);
    app.once('browser-window-created', (_, window) => {
      window.webContents.once('did-finish-load', () => capture(window).then(() => app.exit(0), fail));
    });
    require('../dist/main/main.cjs');
  } else {
    app.exit(launch() || launch(true));
  }
} catch (error) {
  fail(error);
}
