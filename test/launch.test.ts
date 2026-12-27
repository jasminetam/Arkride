/** Launching, resuming and stopping omp. */
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { type TestContext, test } from 'node:test';
import { setImmediate as settled } from 'node:timers/promises';
import { OmpClient } from '../src/main/omp.ts';
import { Session, type SessionHost, startedWork } from '../src/main/session.ts';
import { suggestionsPrompt } from '../src/shared/suggestions.ts';

/** A child process as Node runs one: `close` follows the exit once both outputs have closed. */
function fakeChild() {
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null as number | null,
    signalCode: null,
    pid: 4242,
    closed: false,
  });
  let open = 2;
  const maybeClose = () => {
    if (open || child.exitCode === null || child.closed) return;
    child.closed = true;
    child.emit('close', child.exitCode);
  };
  for (const stream of [child.stdout, child.stderr]) {
    stream.once('close', () => {
      open--;
      maybeClose();
    });
  }
  const exit = () => {
    child.exitCode = 0;
    child.emit('exit', 0);
    maybeClose();
  };
  return { child, exit };
}

function mockSpawn(t: TestContext, spawn: (command: string, args: string[]) => unknown) {
  t.mock.method(childProcess, 'spawn', spawn);
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
}

/** An omp that was started: whether it has ended, and the commands it was sent. */
interface Omp {
  child: { closed: boolean; stdout: PassThrough };
  sent: string[];
  args: string[];
  state: { model: { provider: string; id: string }; thinkingLevel: string };
}

async function setup(t: TestContext, settings: Partial<SessionHost['settings']> = {}) {
  const omps: Omp[] = [];
  const prompts: object[] = [];
  /** Run when omp is asked for this command, before it answers. */
  const on: Record<string, (() => void) | undefined> = {};
  mockSpawn(t, (_, args) => {
    const { child, exit } = fakeChild();
    const state = { model: { provider: 'anthropic', id: 'sonnet' }, thinkingLevel: 'low' };
    const omp = { child, args, state, sent: [] as string[] };
    omps.push(omp);
    const emit = (frame: object) => child.stdout.write(`${JSON.stringify(frame)}\n`);
    createInterface(child.stdin).on('line', line => {
      const command = JSON.parse(line);
      omp.sent.push(command.type);
      on[command.type]?.();
      if (command.type === 'set_model') state.model = { provider: command.provider, id: command.modelId };
      if (command.type === 'set_thinking_level') state.thinkingLevel = command.level;
      if (command.type === 'prompt') {
        const overlay = JSON.parse(readFileSync(args[args.indexOf('--config') + 1]!, 'utf8'));
        prompts.push({
          message: command.message,
          model: `${state.model.provider}/${state.model.id}`,
          thinking: state.thinkingLevel,
          worker: overlay.task.agentModelOverrides.task,
          reviewer: overlay.task.agentModelOverrides.reviewer,
          policies: overlay.auth?.accountPolicies,
          fallback: overlay.retry?.fallbackChains['openai-codex/*'],
        });
      }
      if (!child.stdin.writableEnded) emit({ type: 'response', id: command.id, success: true, data: command.type === 'get_state' ? state : {} });
    });
    child.stdin.on('finish', () => {
      child.stdout.end();
      child.stderr.end();
      child.stdout.resume();
      child.stderr.resume();
      exit();
    });
    setImmediate(() => emit({ type: 'ready' }));
    return child;
  });

  const folder = await mkdtemp(join(tmpdir(), 'arkride-'));
  const host: SessionHost = {
    folder,
    omp: process.execPath,
    settings: { maxWorkers: 2, webui: { model: 'm' }, ...settings } as SessionHost['settings'],
    webui: null,
    quota: async () => ({ accounts: [] }),
    browserTool: async () => [],
    push: () => {},
    changed: () => {},
    commands: () => {},
    mcpChanged: () => {},
    attention: () => {},
    mergeTool: async () => '',
    isolate: async () => {},
    filesChanged: () => {},
  };
  const choice = { model: '', thinking: '' };
  const session = new Session({ id: 's', projectId: 'p', title: '', updatedAt: 0, planner: choice, workers: [], approval: 'yolo', assistants: [] }, folder, host);
  t.after(async () => {
    await session.stop();
    await rm(folder, { recursive: true, force: true, maxRetries: 10 });
  });
  const errors = async () => (await session.snapshot()).agents[0]!.items.filter(item => item.kind === 'notice' && item.level === 'error');
  const finish = async () => {
    const ended = session.waitForEnd();
    omps.at(-1)!.child.stdout.write('{"type":"session_settled"}\n');
    await ended;
  };
  return { session, host, omps, on, errors, prompts, finish };
}

const astra = { model: 'openai-codex/gpt-6.3-astra', thinking: 'high' };
const worker = { ...astra, thinking: 'medium' };
const selected = { ...astra, worker: `${worker.model}:medium`, reviewer: `${astra.model}:high`, policies: undefined, fallback: undefined };

test('plain prompts and Send all honor the selected planner and worker despite resumed or silently changed omp state', async t => {
  const { session, host, omps, prompts, finish } = await setup(t);
  const file = join(host.folder, 'saved.jsonl');
  await writeFile(file, '');
  session.record.sessionFile = file;
  await session.assign(astra, [worker]);
  await session.prompt('Review it');
  const omp = omps[0]!;
  assert.equal(omp.args[omp.args.indexOf('--resume') + 1], file);
  assert.deepEqual(prompts, [{ message: 'Review it', ...selected }]);
  await finish();

  omp.state.model = { provider: 'anthropic', id: 'sonnet' };
  omp.state.thinkingLevel = 'low';
  await session.prompt(suggestionsPrompt(['Fix it', 'Test it']));
  assert.deepEqual(prompts.at(-1), { message: '1. Fix it\n2. Test it', ...selected });
  await finish();

  const next = { model: 'openai-codex/other', thinking: 'low' };
  await session.assign(next, [astra]);
  await session.prompt('Again');
  assert.deepEqual(prompts.at(-1), { ...selected, message: 'Again', ...next, worker: `${astra.model}:high`, reviewer: `${next.model}:low` });
  assert.equal(omps.length, 1);
});

test('an active steer keeps the running model, and an idle prompt fixes only what drifted', async t => {
  const { session, omps, prompts, finish } = await setup(t);
  await session.assign(astra, [worker]);
  await session.prompt('Start');
  const omp = omps[0]!;
  omp.state.thinkingLevel = 'low';
  await session.prompt('Steer');
  assert.deepEqual(prompts.at(-1), { ...selected, message: 'Steer', thinking: 'low' });
  await finish();
  const before = omp.sent.length;
  await session.prompt('Repair thinking');
  assert.deepEqual(prompts.at(-1), { ...selected, message: 'Repair thinking' });
  await finish();
  await session.prompt('Already correct');
  assert.deepEqual(
    omp.sent.slice(before).filter(type => type === 'set_model' || type === 'set_thinking_level'),
    ['set_thinking_level'],
  );
});

test('session accounts and fallbacks survive assignment and fork without following or mutating Settings', async t => {
  const { session, host, prompts, finish } = await setup(t, {
    defaults: { planner: { ...astra, thinking: 'medium' }, workers: [astra], approval: 'yolo' },
    preferredAccounts: { 'openai-codex': { accountId: 'global' } },
    fallbackModels: [{ model: 'anthropic/sonnet', thinking: 'low' }],
  });
  // Node answers omp's config and account queries in the temporary project; RPC uses the fake child.
  await writeFile(join(host.folder, 'config'), 'console.log("{}")');
  await writeFile(join(host.folder, 'usage'), 'console.log(\'{"accounts":[]}\')');
  const file = join(host.folder, 'saved.jsonl');
  await writeFile(file, '');
  session.record.sessionFile = file;
  const settings = structuredClone(host.settings);
  await session.assign(astra, [worker]);
  await session.prompt('Legacy');
  assert.deepEqual(prompts.at(-1), {
    ...selected,
    message: 'Legacy',
    policies: [{ provider: 'openai-codex', account: { accountId: 'global' }, priority: 1 }],
    fallback: ['anthropic/sonnet:low'],
  });
  await finish();
  const routing = {
    preferredAccounts: { 'openai-codex': { accountId: 'local' } },
    disabledAccounts: {},
    fallbackModels: [{ model: 'other/model', thinking: 'high' }],
  };
  await session.assign(astra, [worker], false, routing);
  await session.assign(astra, [worker]);
  await session.prompt('Local');
  assert.deepEqual(prompts.at(-1), {
    ...selected,
    message: 'Local',
    policies: [{ provider: 'openai-codex', account: { accountId: 'local' }, priority: 1 }],
    fallback: ['other/model:high'],
  });
  await finish();
  assert.deepEqual((await session.fork()).routing, routing);
  await session.assign(astra, [worker], false, { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] });
  await session.prompt('None');
  assert.deepEqual(prompts.at(-1), { ...selected, message: 'None' });
  assert.deepEqual(host.settings, settings);
});

test('the session alone restricts the orchestrator, advisor and workers until its accounts are re-enabled', async t => {
  const provider = 'openai-codex';
  const { session, host, omps, finish } = await setup(t, { disabledAccounts: { [provider]: ['account:b'] } });
  const accounts = ['account:a', 'account:b'].map(identityKey => ({ provider, identityKey }));
  await writeFile(join(host.folder, 'usage'), `console.log(JSON.stringify(${JSON.stringify({ accounts })}))`);
  const routing = { preferredAccounts: {}, disabledAccounts: { [provider]: ['account:a'] }, fallbackModels: [] };
  await session.assign(astra, [worker], false, routing);
  await session.prompt('Restricted');
  const { args } = omps[0]!;
  const overlayFile = args[args.indexOf('--config') + 1]!;
  assert.deepEqual(JSON.parse(readFileSync(overlayFile, 'utf8')).task.agentAccountPools.task, { [provider]: ['account:b'] });

  // omp loads this extension from a file generated only at launch.
  const file = args.find((arg, index) => args[index - 1] === '-e' && arg.endsWith('.accounts.ts'));
  assert.ok(file);
  const extension = readFileSync(file, 'utf8');
  const { default: install } = await import(`data:text/javascript,${encodeURIComponent(extension)}`);
  const calls: unknown[][] = [];
  const restrict = (...args: unknown[]) => calls.push(args);
  install({
    on(event: string, handler: (event: object, context: object) => void) {
      if (event === 'session_start') handler({}, { sessionManager: { getSessionId: () => 's' }, modelRegistry: { authStorage: { sessions: { restrict } } } });
    },
  });
  assert.deepEqual(calls, [
    [provider, 's', ['account:b']],
    [provider, 's-advisor', ['account:b']],
  ]);
  await finish();

  await session.assign(astra, [worker], false, { ...routing, disabledAccounts: {} });
  await session.prompt('Unrestricted');
  assert.equal(omps.at(-1)!.args.includes(file), false);
  assert.equal(JSON.parse(readFileSync(overlayFile, 'utf8')).task.agentAccountPools, undefined);
  assert.deepEqual(host.settings.disabledAccounts, { [provider]: ['account:b'] });
});

test('a policy change during startup replaces the launch before its first prompt', async t => {
  const { session, host, omps, on, prompts } = await setup(t);
  await writeFile(join(host.folder, 'config'), 'console.log("{}")');
  await session.assign(astra, [worker], false, { preferredAccounts: { 'openai-codex': { accountId: 'local' } }, disabledAccounts: {}, fallbackModels: [] });
  let changed: Promise<unknown> | undefined;
  on.set_host_tools = () => {
    on.set_host_tools = undefined;
    changed = session.assign(astra, [worker], false, { preferredAccounts: {}, disabledAccounts: {}, fallbackModels: [] });
  };
  await session.prompt('Go');
  await changed;
  assert.equal(omps.length, 2);
  assertOnlyLastRuns(omps);
  assert.deepEqual(prompts, [{ ...selected, message: 'Go' }]);
});

/** Every omp has exited but the last, which got the only prompt. */
function assertOnlyLastRuns(omps: Omp[]) {
  const last = omps.at(-1)!;
  for (const omp of omps.slice(0, -1)) {
    assert.equal(omp.child.closed, true);
    assert.equal(omp.sent.includes('prompt'), false);
  }
  assert.equal(last.child.closed, false);
  assert.equal(last.sent.filter(type => type === 'prompt').length, 1);
}

for (const how of ['abort', 'stop'] as const) {
  test(`${how} before omp is spawned: none is, and a later prompt starts one`, async t => {
    const { session, omps, errors } = await setup(t);
    const first = session.prompt('Go');
    await session[how]();
    await first;
    assert.equal(omps.length, 0);
    assert.equal(session.status, 'idle');
    await session.prompt('Again');
    assert.equal(omps.length, 1);
    assertOnlyLastRuns(omps);
    assert.deepEqual(await errors(), []);
  });

  test(`${how} between spawn and prompt: that omp gets no prompt and ends, and a later prompt starts another`, async t => {
    const { session, omps, on, errors } = await setup(t);
    let called: Promise<unknown> | undefined;
    on.set_host_tools = () => {
      on.set_host_tools = undefined;
      called = session[how]();
    };
    await session.prompt('Go');
    await called;
    if (how === 'stop') assert.equal(omps[0]!.child.closed, true);
    assert.equal(session.status, 'idle');
    await session.prompt('Again');
    assert.equal(omps.length, 2);
    assertOnlyLastRuns(omps);
    assert.deepEqual(await errors(), []);
  });
}

test('a prompt waiting for an idle omp to close can be aborted', async t => {
  const { session, omps, errors } = await setup(t);
  await session.prompt('Go');
  omps[0]!.child.stdout.write(`${JSON.stringify({ type: 'session_settled' })}\n`);
  await settled();
  session.reload(); // Nothing at work: this omp closes now.
  const waiting = session.prompt('Never sent');
  await session.abort();
  await waiting;
  assert.equal(session.status, 'idle');
  await session.stop();
  assert.equal(omps.length, 1);
  assert.equal(omps[0]!.child.closed, true);
  assert.equal(omps[0]!.sent.filter(type => type === 'prompt').length, 1);
  assert.deepEqual(await errors(), []);
});

test('a deleted session starts no omp', async t => {
  const { session, omps } = await setup(t);
  const first = session.prompt('Go');
  await session.delete();
  await first;
  await session.prompt('Again');
  assert.equal(omps.length, 0);
});

test('only work that began after the user agreed blocks an update', () => {
  const [running, idle, later] = [{ hasWork: true }, { hasWork: false }, { hasWork: true }];
  const agreed = new Set([running]);
  assert.deepEqual(startedWork([running, idle], agreed), []);
  idle.hasWork = true;
  assert.deepEqual(startedWork([running, idle, later], agreed), [idle, later]);
});

const client = (onExit: (error: Error) => void = () => {}) => new OmpClient({ omp: 'omp', cwd: tmpdir(), args: [], onFrame: () => {}, onExit });

test('stop ends although something else holds the output of the exited omp open', async t => {
  const { child, exit } = fakeChild();
  mockSpawn(t, () => child);
  const omp = client();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let stopped = false;
  const stopping = omp.stop().then(() => (stopped = true));
  exit();
  assert.equal(child.closed, false);
  t.mock.timers.tick(1000);
  for (let turn = 0; turn < 5; turn++) await settled();
  assert.equal(stopped, true);
  await stopping;
});

test('omp is killed even when handling the lost connection throws', t => {
  const { child } = fakeChild();
  const killed: unknown[] = [];
  mockSpawn(t, (command, args) => (command === 'taskkill' ? killed.push(args) : child));
  t.mock.method(process, 'kill', (pid: number) => killed.push(pid));
  client(() => {
    throw new Error('disk full');
  });
  assert.throws(() => child.stdout.emit('data', Buffer.from('not json\n')), /disk full/);
  assert.equal(killed.length, 1);
});
