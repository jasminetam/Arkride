import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { Terminals } from '../src/main/terminal.ts';
import { LIVE_LOG_LIMIT, type TerminalEvent } from '../src/shared/live.ts';

const WINDOWS = process.platform === 'win32';

function fixture(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'arkride-terminal-'));
  mkdirSync(join(folder, 'sub'));
  const events: TerminalEvent[] = [];
  const waiters = new Set<() => void>();
  const terminals = new Terminals(event => {
    events.push(event);
    for (const check of waiters) check();
  });
  t.after(() => {
    terminals.cleanup();
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  });
  const output = () => events.map(event => ('data' in event ? event.data : '')).join('');
  /** Resolves once the output streamed so far matches. */
  const until = (pattern: RegExp) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const check = () => {
      if (!pattern.test(output())) return;
      waiters.delete(check);
      resolve();
    };
    waiters.add(check);
    check();
    return promise;
  };
  return { folder, terminals, events, until };
}

test('runs commands line by line in a persistent shell', async t => {
  const { folder, terminals, events, until } = fixture(t);
  assert.equal(terminals.status('a'), null);
  assert.throws(() => terminals.input('a', 'echo hi'), /Start the terminal first/);
  const started = terminals.start('a', folder);
  assert.deepEqual({ running: started.running, cwd: started.cwd, log: started.log }, { running: true, cwd: folder, log: '' });
  assert.equal(terminals.start('a', folder).running, true);
  assert.equal(terminals.cwdOf('a'), folder);

  terminals.input('a', 'echo hello-terminal');
  await until(/^hello-terminal$/m);
  terminals.input('a', 'cd sub');
  terminals.input('a', WINDOWS ? '(Get-Location).Path' : 'pwd');
  await until(/[\\/]sub$/m);
  const { log } = terminals.status('a')!;
  assert.match(log, /^> echo hello-terminal\nhello-terminal\n/);
  assert.equal(log.match(/hello-terminal/g)?.length, 2, 'the renderer does not echo, and the shell does not either');

  assert.throws(() => terminals.input('a', 'echo one\necho two'), /one line/);
  assert.throws(() => terminals.input('a', '   '), /Enter a command/);
  assert.throws(() => terminals.input('a', 'x'.repeat(4097)), /at most/);

  const stopped = terminals.stop('a')!;
  assert.equal(stopped.running, false);
  assert.equal(stopped.exit, 'Stopped');
  assert.deepEqual(events.at(-1), { id: 'a', exit: 'Stopped' });
  assert.match(stopped.log, /hello-terminal/);
  assert.throws(() => terminals.input('a', 'echo again'), /Start the terminal first/);

  terminals.clear('a');
  assert.equal(terminals.status('a')!.log, '');
  terminals.cleanup('a');
  assert.equal(terminals.status('a'), null);
});

test('keeps only the end of a long output', async t => {
  const { folder, terminals, until } = fixture(t);
  terminals.start('a', folder);
  terminals.input('a', WINDOWS ? `'x' * ${LIVE_LOG_LIMIT + 100}` : `printf '%0${LIVE_LOG_LIMIT + 100}d\\n' 0`);
  terminals.input('a', 'echo end-of-output');
  await until(/^end-of-output$/m);
  const { log } = terminals.status('a')!;
  assert.equal(log.length, LIVE_LOG_LIMIT);
  assert.ok(log.endsWith('end-of-output\n'));
});
