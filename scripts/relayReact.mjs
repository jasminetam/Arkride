import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { build } from 'esbuild';

const fixture = `
import { createElement as h, Suspense, useState } from 'react';
import { createRoot } from 'react-dom/client';
const pending = new Promise(() => {});
function Pending() { throw pending; }
function Counter({ label }) {
  const [count, setCount] = useState(0);
  return h('button', { onClick: () => setCount(count + 1) }, label, count);
}
function App() {
  return h('main', null,
    h(Counter, { label: 'fixture-private-' }),
    h(Suspense, { fallback: h('p', null, 'Waiting') }, h(Pending)));
}
createRoot(document.getElementById('app')).render(h(App));`;

export async function relayReact(run, tabId) {
  const { outputFiles } = await build({ stdin: { contents: fixture, resolveDir: process.cwd() }, bundle: true, write: false, define: { 'process.env.NODE_ENV': '"production"' } });
  const server = createServer((request, response) => {
    if (request.url === '/react.js') response.writeHead(200, { 'Content-Type': 'text/javascript' }).end(outputFiles[0].contents);
    else response.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>React test</title><div id="app"></div><script src="/react.js"></script>');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await run('navigate', { tabId, url: `http://127.0.0.1:${server.address().port}/` });
    await run('reactEnable', { tabId });
    await run('wait', { tabId, text: 'fixture-private-0' });
    const tree = await run('reactTree', { tabId });
    assert.doesNotMatch(tree, /fixture-private/);
    const counter = JSON.parse(tree).nodes.find(node => node.name === 'Counter');
    assert(counter);
    const details = await run('reactInspect', { tabId, nodeId: counter.nodeId });
    assert.doesNotMatch(details, /fixture-private/);
    assert.equal(JSON.parse(details).propCount, 1);
    assert(JSON.parse(await run('reactSuspense', { tabId })).some(node => node.suspense === 'pending'));
    await run('click', { tabId, selector: 'button' });
    await run('wait', { tabId, text: 'fixture-private-1' });
    const updates = JSON.parse(await run('reactRenders', { tabId }));
    assert(updates.nodes.some(node => node.nodeId === counter.nodeId && node.renders > counter.renders));
    console.log('React tree, inspect, Suspense and render counters verified');
  } finally {
    server.close();
  }
}
