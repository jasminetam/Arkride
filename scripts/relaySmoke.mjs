// After npm run build:extension, run node scripts/relaySmoke.mjs (or set ARKRIDE_CHROMIUM to Chromium).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { WebSocket } from 'ws';
import { webpKeyframe } from '../src/shared/browserWebm.ts';
import { relayReact } from './relayReact.mjs';

const extension = resolve('dist/extension');
const worker = 'chrome-extension://pofolhlbhhegndbgbpmfeebplbhcepcj/background.js';
const executable = process.env.ARKRIDE_CHROMIUM || `${process.env['ProgramFiles(x86)']}/Microsoft/Edge/Application/msedge.exe`;
const fixture = frameOrigin => `<!doctype html><title>Relay test</title>
<style>
body {min-height:1200px}
 header {position:absolute;top:0;right:0;width:30%;height:25vh;background:#2563eb;color:white;font: bold 4vw system-ui;display:grid;place-items:center}
 header.second {background:#dc382a}
 body:has(#agree:checked) header {background:#16834b}
form {position:absolute;left:90px;top:90px}
input[type=range] {position:absolute;left:90px;top:180px;width:420px;height:40px;margin:0}
iframe {position:absolute;left:90px;top:260px;height:80px}
</style>
<form><input id=entry value=original><label><input type=checkbox id=agree onchange="document.querySelector('strong').hidden=!checked;performance.mark('agreement')">Agree</label>
<strong hidden>Confirmed</strong></form>
<iframe name=details srcdoc="<p>Inside details</p>"></iframe>
<iframe name=remote style="left:410px" src="${frameOrigin}/remote"></iframe>
<input type=range min=0 max=100 value=0 aria-label=Position oninput="document.querySelector('output').value='Position: '+value">
<output>Position: 0</output>
<form hidden toolname="fixture_form" tooldescription="Local fixture form"><input name="query"></form>
 <header></header>
 <script>
 const header = document.querySelector('header');
 const second = location.pathname === '/two';
 header.classList.toggle('second', second);
 header.textContent = second ? 'Review' : 'Intake';
 // Debugger infobars can change height. A thumbnail must never shrink the page to the capture width.
 const originalWidth = innerWidth;
 addEventListener('resize', () => {
   if (innerWidth !== originalWidth) header.textContent = originalWidth + ' -> ' + innerWidth;
 });
 (document.modelContext ?? navigator.modelContext)?.registerTool({
  name: 'lookup',
  description: 'Look up a local fixture value',
  inputSchema: {type:'object', properties:{query:{type:'string'}}, required:['query']},
  execute: ({query}) => ({content:[{type:'text', text:'found:'+query}]})
});
</script>`;

async function verifyVideo(run, tabId, bytes) {
  assert.equal(bytes.toString('hex', 0, 4), '1a45dfa3');
  const playback = await serve(`<!doctype html><output></output>
    <video muted preload="auto"></video>
    <script>
    const video = document.querySelector('video');
    const output = document.querySelector('output');
    video.onloadeddata = () => {
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(video, 0, 0, 300, 150);
      const pixels = ctx.getImageData(0, 0, 300, 150).data;
      const content = pixels.some((v, i) => i % 4 === 0 && v < 160) && pixels.some((v, i) => i % 4 === 0 && v > 220);
      output.value = 'Video: ' + video.videoWidth + 'x' + video.videoHeight + (content ? ' decoded' : ' blank');
    };
    video.onerror = () => { output.value = 'Video: ' + video.error.message; };
    video.src = 'data:video/webm;base64,${bytes.toString('base64')}';
    </script>`);
  try {
    // Chromium can defer media loading in a background tab.
    await run('show', { tabId });
    await run('navigate', { tabId, url: playback.origin });
    await run('wait', { tabId, text: 'Video:' });
    const result = await run('inspect', { tabId, selector: 'output' });
    assert.match(result, /^Video: [1-9]\d*x[1-9]\d* decoded$/);
    console.log(result);
  } finally {
    playback.server.close();
  }
}

async function verifyPreviews(evaluate, run, opened, output, firstId) {
  // Collect by request, not arrival order: a capture may finish after the tool result.
  await evaluate(`{
    self.previewFrames = new Map();
    self.enableFrames = start => {
      const ready = Promise.withResolvers();
      self.batch = ready.promise;
      tools.setPreviews(frame => {
        previewFrames.set(frame.id, frame);
        if (previewFrames.has(start) && previewFrames.has(start + 1)) ready.resolve();
      });
    };
    enableFrames(${firstId});
  }`);
  const pair = (action, args) => Promise.all(opened.map(tabId => run(action, { tabId, ...args })));
  await pair('read');
  await evaluate('batch.then(() => tools.setPreviews(null))');
  await pair('check', { selector: '#agree' });
  await evaluate(`enableFrames(${firstId + 4})`);
  await pair('read');
  const frames = await evaluate(`batch.then(async () => Promise.all([...previewFrames.values()].map(async frame => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(frame.webp)], {type:'image/webp'}));
    const ctx = new OffscreenCanvas(1,1).getContext('2d');
    ctx.drawImage(bitmap,bitmap.width*0.9,bitmap.height*0.05,1,1,0,0,1,1);
    bitmap.close();
    return {...frame, pixel:Array.from(ctx.getImageData(0,0,1,1).data)};
  })))`);
  await evaluate('tools.setPreviews(null)');
  await pair('uncheck', { selector: '#agree' });
  assert.deepEqual(await pair('inspect', { selector: 'header', field: 'text' }), ['Intake', 'Review'], 'Preview capture resized the page');
  assert.equal(frames.length, 4, 'Disabled requests must not deliver previews');
  for (const { id, tabId, webp, pixel } of frames) {
    const index = id - firstId;
    assert([0, 1, 4, 5].includes(index));
    assert.equal(tabId, opened[index % 2]);
    assert(webp.length <= 256 * 1024);
    const bytes = Buffer.from(webp, 'base64');
    assert(webpKeyframe(bytes), 'Expected a lossy WebP keyframe');
    await writeFile(join(output, `preview-${index % 2}-${index >= 4 ? 'checked' : 'initial'}.webp`), bytes);
    const [red, green, blue] = pixel;
    assert(index >= 4 ? green > red + 60 : index ? red > blue + 80 : blue > red + 80, `Wrong preview content for tab ${tabId} in frame ${index}: ${pixel}`);
  }
  console.log('Verified distinct foreground and background WebP previews');
}

// DevTools only bootstraps Arkride's own service worker. Never attach to a page target.
async function connect(browser, signal) {
  const lines = createInterface({ input: browser.stderr, signal });
  let socket;
  for await (const line of lines) {
    const url = /DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/\S+)/.exec(line)?.[1];
    if (!url) continue;
    socket = new WebSocket(url);
    break;
  }
  assert(socket, 'No Chromium debugging endpoint');
  await once(socket, 'open', { signal });
  const requests = new Map();
  let next = 0;
  let started = Promise.withResolvers();
  let previous;
  function send(method, params, sessionId) {
    const id = ++next;
    const request = Promise.withResolvers();
    requests.set(id, request);
    socket.send(JSON.stringify({ id, method, params, sessionId }));
    return request.promise;
  }
  socket.on('message', data => {
    const { id, params, result, error } = JSON.parse(data);
    const target = params?.targetInfo;
    if (target?.type === 'service_worker' && target.url === worker && target.targetId !== previous) started.resolve(target.targetId);
    if (!requests.has(id)) return;
    const request = requests.get(id);
    requests.delete(id);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
  });
  await send('Target.setDiscoverTargets', { discover: true, filter: [{ type: 'service_worker' }] });
  async function attach() {
    const targetId = await started.promise;
    previous = targetId;
    started = Promise.withResolvers();
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const runtime = (method, params) => send(method, params, sessionId);
    const { exceptionDetails } = await runtime('Runtime.evaluate', {
      expression: `new Promise(resolve => {
        if (self.chrome?.runtime?.onMessage.hasListeners()) resolve();
        else self.addEventListener('activate', () => resolve(), {once:true});
      })`,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    return runtime;
  }
  return { attach, close: () => send('Browser.close') };
}

async function exercise({ attach }, origin, output) {
  const first = await attach();
  // Let first-install initialization write the default control state before replacing the worker.
  const { exceptionDetails } = await first('Runtime.evaluate', {
    expression: `new Promise(resolve => {
      chrome.storage.local.onChanged.addListener(changes => { if (changes.control) resolve(); });
      chrome.storage.local.get('control').then(state => { if ('control' in state) resolve(); });
    }).then(() => chrome.runtime.reload())`,
    awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
  const runtime = await attach();
  console.log('Arkride worker reloaded');
  async function evaluate(expression) {
    const { result, exceptionDetails } = await runtime('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  }
  // The production IIFE keeps the tools namespace private. Locate its live export object without changing the bundle.
  const { result } = await runtime('Runtime.evaluate', { expression: 'Object.prototype' });
  const { objects } = await runtime('Runtime.queryObjects', { prototypeObjectId: result.objectId });
  await runtime('Runtime.callFunctionOn', {
    objectId: objects.objectId,
    functionDeclaration: `function () { self.tools = this.find(o => Object.hasOwn(o,'run') && Object.hasOwn(o,'setControl') && Object.hasOwn(o,'subscribeActivity')); }`,
  });
  await evaluate(`new Promise(resolve => {
    const unsubscribe = tools.subscribe(() => { if (tools.controlOn()) { unsubscribe(); resolve(); } });
    chrome.storage.local.set({control: true});
  })`);
  let id = 0;
  const run = (action, args = {}) => evaluate(`tools.run(${++id}, ${JSON.stringify({ action, ...args })}).then(([content]) => content.text ?? content)`);
  const opened = [];
  try {
    for (const path of ['/one', '/two']) {
      const loaded = await run('open', { url: origin + path });
      assert.match(loaded, /^Loaded tab \d+ "Relay test"/);
      opened.push(Number(loaded.match(/\d+/)[0]));
    }
    const groups = await evaluate(`chrome.tabs.query({url: '${origin}/*'}).then(tabs => Promise.all(tabs.map(tab => chrome.tabGroups.get(tab.groupId))))`);
    assert.equal(groups.length, 2);
    assert.equal(groups[0].id, groups[1].id);
    assert.equal(groups[0].title, 'Arkride');
    console.log('Tabs', opened, 'group', groups[0].id, groups[0].title);
    const [tabId] = opened;
    await run('show', { tabId });
    for (const tab of opened) assert.match(await run('inspect', { tabId: tab, selector: 'header', field: 'text' }), /^(Intake|Review)$/);
    await verifyPreviews(evaluate, run, opened, output, id + 1);
    assert.match(await run('read', { tabId }), /Position: 0\b/);
    const entry = { tabId, selector: '#entry' };
    const agree = { tabId, selector: '#agree' };
    assert.equal(await run('inspect', { ...entry, field: 'value' }), 'original');
    await run('fill', { ...entry, text: 'relay input' });
    assert.equal(await run('inspect', { ...entry, field: 'value' }), 'relay input');
    assert.equal(await run('inspect', { ...agree, field: 'checked' }), 'false');
    await run('check', agree);
    assert.equal(await run('inspect', { ...agree, field: 'checked' }), 'true');
    assert.equal(await run('wait', { tabId, text: 'Confirmed' }), 'Text appeared.');
    const frames = JSON.parse(await run('frames', { tabId }));
    assert(frames.some(frame => frame.name === 'details' && frame.accessible));
    assert.equal(await run('inspect', { tabId, frame: 'details', selector: 'p', field: 'text' }), 'Inside details');
    const remoteFrame = frames.find(item => item.name === 'remote');
    assert(remoteFrame?.accessible);
    assert.match(remoteFrame.frame, /^frame:\d+$/);
    assert.equal(await run('inspect', { tabId, frame: remoteFrame.frame, selector: 'p', field: 'text' }), 'Second origin');
    console.log('Cross-origin frame verified:', remoteFrame.frame);
    const metrics = JSON.parse(await run('metrics', { tabId }));
    assert(metrics.pageHeight >= 1200 && metrics.pageHeight > metrics.height);
    const image = await run('screenshot', { tabId, fullPage: true, format: 'png' });
    assert.equal(image.mimeType, 'image/png');
    const png = Buffer.from(image.data, 'base64');
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), Math.max(metrics.width, metrics.pageWidth));
    assert.equal(png.readUInt32BE(20), metrics.pageHeight);
    await writeFile(join(output, 'fullPage.png'), png);
    console.log('Form and frame verified; full-page PNG', png.readUInt32BE(16), 'x', metrics.pageHeight);
    // The agent screenshot intentionally hides its cursor. Capture the user view inside the extension instead.
    async function capture(name, x, other) {
      const { png, here, there } = await evaluate(`(async () => {
        const png = await chrome.tabs.captureVisibleTab({format:'png'});
        const bitmap = await createImageBitmap(new Blob([Uint8Array.fromBase64(png.split(',')[1])], {type:'image/png'}));
        const ctx = new OffscreenCanvas(24,32).getContext('2d');
        function purple(x) {
          ctx.drawImage(bitmap,x,200,24,32,0,0,24,32);
          const pixels = ctx.getImageData(0,0,24,32).data;
          let count = 0;
          for(let i=0;i<pixels.length;i+=4) if(pixels[i]===167 && pixels[i+1]===139 && pixels[i+2]===250) count++;
          return count;
        }
        return {png,here:purple(${x}),there:purple(${other})};
      })()`);
      await writeFile(join(output, `${name}.png`), Buffer.from(png.split(',')[1], 'base64'));
      console.log(name, 'cursor pixels at target / other:', here, there);
      assert(here > 20 && there === 0);
    }
    await run('hover', { tabId, x: 98, y: 200 });
    await capture('hover', 98, 502);
    await run('drag', { tabId, x: 98, y: 200, toX: 502, toY: 200 });
    await capture('drag', 502, 98);
    const read = await run('read', { tabId });
    assert.match(read, /Position: 100\b/);
    console.log('Position: 0 -> 100');

    async function exportBytes(action, kind) {
      const result = await run(action, { tabId });
      const prefix = `arkride-export:${kind}:`;
      assert(result.startsWith(prefix), `Missing ${kind} export from ${action}`);
      const bytes = Buffer.from(result.slice(prefix.length), 'base64');
      console.log(kind, bytes.length, 'bytes');
      return bytes;
    }
    const pdf = await exportBytes('pdf', 'pdf');
    assert.equal(pdf.toString('ascii', 0, 5), '%PDF-');
    assert(pdf.subarray(-32).includes('%%EOF'));
    await run('profileStart', { tabId });
    await run('hover', agree);
    await run('read', { tabId });
    const profile = JSON.parse(await exportBytes('profileStop', 'cpuprofile'));
    assert(profile.nodes.length && profile.endTime > profile.startTime);
    await run('traceStart', { tabId });
    await run('uncheck', agree);
    const trace = JSON.parse(await exportBytes('traceStop', 'trace'));
    assert(trace.traceEvents.some(event => event.name === 'mark' && Number.isFinite(event.ts)));
    await run('harStart', { tabId });
    await run('reload', { tabId });
    const har = JSON.parse(await exportBytes('harStop', 'har'));
    assert(har.log.entries.some(item => item.request.url === `${origin}/` && item.response.status === 200));
    assert(har.log.entries.every(({ request }) => request.url === 'about:blank' || request.url === `${new URL(request.url).origin}/`));
    await run('recordStart', { tabId });
    const status = JSON.parse(await run('recording', { tabId }));
    assert(status.recording && status.frames >= 1);
    await run('recordRestart', { tabId });
    await run('click', agree);
    const video = await exportBytes('recordStop', 'webm');
    await writeFile(join(output, 'recording.webm'), video);
    await verifyVideo(run, opened[1], video);
    await run('show', { tabId });

    const discovery = JSON.parse(await run('webmcpList', { tabId }));
    assert.equal(typeof discovery.supported, 'boolean');
    if (discovery.supported) {
      assert(discovery.tools.some(tool => tool.name === 'lookup'));
      const invocation = JSON.parse(await run('webmcpInvoke', { tabId, name: 'lookup', arguments: { query: 'relay' }, confirm: true }));
      assert.match(JSON.stringify(invocation.result), /found:relay/);
      const events = JSON.parse(await run('webmcpEvents', { tabId }));
      assert(events.events.some(event => event.method === 'WebMCP.toolInvoked'));
      assert(events.events.some(event => event.method === 'WebMCP.toolResponded'));
      console.log('WebMCP invocation verified');
    } else {
      assert(discovery.tools.some(tool => tool.name === 'fixture_form'));
      console.log('WebMCP invocation unavailable; declarative discovery verified');
    }
    await relayReact(run, tabId);
  } finally {
    for (const tabId of opened) console.log(await run('close', { tabId }));
    await evaluate('tools.setControl(false)');
  }
}

const output = await mkdtemp(join(tmpdir(), 'arkride-relay-'));
console.log('Evidence:', output);
const profile = join(output, 'profile');
const data = join(output, 'data');
async function serve(html) {
  const server = createServer((_, response) => response.writeHead(200, { 'Content-Type': 'text/html', 'Document-Policy': 'js-profiling' }).end(html));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  // Windows can allocate port 10080, which Chromium blocks as unsafe.
  if (server.address().port === 10080) {
    try {
      return await serve(html);
    } finally {
      server.close();
    }
  }
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}
const remote = await serve('<!doctype html><p>Second origin</p>');
const local = await serve(fixture(remote.origin));
const browser = spawn(
  executable,
  [
    '--headless=new',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--enable-experimental-web-platform-features',
    '--force-device-scale-factor=1',
    `--user-data-dir=${profile}`,
    `--disable-extensions-except=${extension}`,
    `--load-extension=${extension}`,
    '--remote-debugging-port=0',
    'about:blank',
  ],
  { env: { ...process.env, ARKRIDE_DATA: data } },
);
const exited = once(browser, 'exit');
const signal = AbortSignal.timeout(20000);
let connection;
try {
  await Promise.race([
    (async () => {
      connection = await connect(browser, signal);
      await exercise(connection, local.origin, output);
    })(),
    exited.then(() => {
      throw new Error('Browser exited unexpectedly');
    }),
    once(signal, 'abort').then(() => {
      throw new Error('Relay smoke deadline exceeded');
    }),
  ]);
} finally {
  local.server.close();
  remote.server.close();
  if (browser.pid && browser.exitCode === null && browser.signalCode === null) {
    if (connection) await connection.close();
    else browser.kill();
    await exited;
  }
  for (const path of [profile, data]) await rm(path, { recursive: true, force: true, maxRetries: 5 });
}
