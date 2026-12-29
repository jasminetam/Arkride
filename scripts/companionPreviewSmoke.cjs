// After build and relaySmoke.mjs: node scripts/companionPreviewSmoke.cjs <relay evidence directory>
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const electron = require('electron');

function launch() {
  assert(process.argv[2], 'Pass the Evidence directory from relaySmoke.mjs');
  const data = mkdtempSync(join(tmpdir(), 'arkride-pet-'));
  try {
    // Bundle only the production window owner, pointing it at the built preload and renderer.
    require('esbuild').buildSync({
      entryPoints: ['src/main/companion.ts'],
      outfile: join(data, 'companion.cjs'),
      bundle: true,
      platform: 'node',
      external: ['electron'],
      define: { __dirname: JSON.stringify(resolve('dist/main')) },
    });
    const result = spawnSync(electron, [__filename, resolve(process.argv[2]), `--user-data-dir=${data}`], {
      stdio: 'inherit',
      env: { ...process.env, ARKRIDE_DATA: data },
    });
    if (result.error) throw result.error;
    return result.status ?? 1;
  } finally {
    rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Composite only Arkride's own transparent windows at their actual relative positions. Never capture the desktop.
async function capture(window) {
  const bounds = window.getBounds();
  const image = await window.webContents.capturePage();
  assert(!image.isEmpty());
  const pixels = image.resize({ width: bounds.width, height: bounds.height }).toBitmap();
  assert.equal(pixels.length, bounds.width * bounds.height * 4);
  return { ...bounds, pixels };
}

function screenshots(output, before, after, panel) {
  const x = Math.min(before.x, panel.x);
  const y = Math.min(before.y, panel.y);
  const width = Math.max(before.x + before.width, panel.x + panel.width) - x;
  const height = Math.max(before.y + before.height, panel.y + panel.height) - y;
  for (const [name, layers] of [
    ['before', [before]],
    ['after', [after, panel]],
  ]) {
    const bitmap = Buffer.alloc(width * height * 4);
    for (const layer of layers) {
      const stride = layer.width * 4;
      for (let row = 0; row < layer.height; row++) {
        const offset = ((layer.y - y + row) * width + layer.x - x) * 4;
        layer.pixels.copy(bitmap, offset, row * stride, (row + 1) * stride);
      }
    }
    const png = electron.nativeImage.createFromBitmap(bitmap, { width, height }).toPNG();
    writeFileSync(join(output, `pet-${name}.png`), png);
  }
}

async function exercise(output) {
  const { app, BrowserWindow } = electron;
  const { Companion } = require(join(process.env.ARKRIDE_DATA, 'companion.cjs'));
  const ready = Promise.withResolvers();
  let enabled = false;
  const companion = new Companion({
    enabled: () => true,
    focused: () => false,
    sessions: () => [],
    position: () => undefined,
    previews(value) {
      enabled = value;
      if (value) ready.resolve();
    },
  });
  const frames = ['initial', 'checked'].flatMap(state =>
    [0, 1].map(index => ({
      tabId: index + 1,
      label: 'Read page',
      webp: readFileSync(join(output, `preview-${index}-${state}.webp`), 'base64'),
    })),
  );
  companion.apply();
  await ready.promise;
  const [pet] = BrowserWindow.getAllWindows();
  assert(pet.isVisible());
  const before = await capture(pet);
  const created = once(app, 'browser-window-created');
  for (const frame of frames.slice(0, 2)) companion.preview(frame.tabId, frame);
  const [, panel] = await created;
  if (!panel.isVisible()) await once(panel, 'show');
  assert(!panel.isFocusable());
  assert.match(panel.webContents.getURL(), /companion\.html\?previews=1/);
  const run = code => panel.webContents.executeJavaScript(code);
  const wait = condition =>
    run(`new Promise(resolve => {
    function check() {
      if (${condition}) requestAnimationFrame(() => resolve(true));
      else requestAnimationFrame(check);
    }
    check();
  })`);
  await wait(`document.images.length === 2 && [...document.images].every(img => img.naturalWidth && img.checkVisibility())`);
  assert.equal(await run('new Set([...document.images].map(img => img.src)).size'), 2);
  screenshots(output, before, await capture(pet), await capture(panel));
  const checked = frames.slice(2).map(frame => `data:image/webp;base64,${frame.webp}`);
  for (const frame of frames.slice(2)) companion.preview(frame.tabId, frame);
  await wait(`document.images.length === 2 && [...document.images].every(img => img.naturalWidth && ${JSON.stringify(checked)}.includes(img.src))`);
  for (const frame of frames.slice(2)) companion.preview(frame.tabId, { ...frame, replay: true });
  await wait(`document.querySelectorAll('video').length === 2`);
  const playback = await run(`Promise.all([...document.querySelectorAll('video')].map(async video => {
    if (!video.ended) await new Promise((resolve,reject) => {
      video.addEventListener('ended', resolve, {once:true});
      video.addEventListener('error', () => reject(new Error(video.error.message)), {once:true});
    });
    return video.videoWidth > 0 && video.currentTime > 0 && video.muted && video.getVideoPlaybackQuality().totalVideoFrames >= 2;
  }))`);
  assert.deepEqual(playback, [true, true]);
  companion.preview(1, null);
  await wait(`document.querySelectorAll('article').length === 1`);
  const closed = once(panel, 'closed');
  companion.preview(2, null);
  await closed;
  assert(pet.isVisible());
  companion.destroy();
  assert(!enabled);
  console.log('Verified Pet live updates, two silent video replays and individual removal. Window composites:', output);
}

if (!process.versions.electron) process.exitCode = launch();
else {
  const { app } = electron;
  app.setPath('userData', process.env.ARKRIDE_DATA);
  app.setPath('sessionData', process.env.ARKRIDE_DATA);
  app.commandLine.appendSwitch('force-device-scale-factor', '1');
  app
    .whenReady()
    .then(() => exercise(process.argv[2]))
    .then(
      () => app.exit(0),
      error => {
        console.error(error);
        app.exit(1);
      },
    );
}
