import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clampCompanion, companionAnswer, type CompanionSession, companionState, companionSuggestionsPrompt } from '../src/shared/companion.ts';
import type { AgentMeta, Item, Status, UiRequest } from '../src/shared/types.ts';

function agent(id: string, status: Status, items: Item[] = [], meta: Partial<AgentMeta> = {}) {
  return { meta: { id, kind: id === 'main' ? 'main' : 'omp', role: '', task: '', model: '', status, activity: '', tokens: 0, cost: 0, ...meta } satisfies AgentMeta, items };
}

function session(id: string, change: Partial<CompanionSession> = {}): CompanionSession {
  return { id, title: id, updatedAt: 1, needsInput: false, busy: false, agents: [agent('main', 'idle')], ...change };
}

const tool = (name: string, intent?: string): Item => ({ kind: 'tool', callId: name, name, args: { command: 'secret' }, status: 'running', output: 'secret', ...(intent && { intent }) });
const running = (items: Item[], meta?: Partial<AgentMeta>) => session('a', { busy: true, agents: [agent('main', 'running', items, meta)] });
const finished = (id: string, status: Status, endedAt: number, updatedAt = endedAt) => session(id, { updatedAt, agents: [agent('main', status, [], { endedAt })] });

test('a question beats work, which beats a finished run; the latest of a kind wins', () => {
  const done = finished('done', 'completed', 50, 9);
  const older = session('older', { busy: true, updatedAt: 2 });
  const newer = session('newer', { busy: true, updatedAt: 3 });
  const asking = session('asking', { needsInput: true, busy: true, updatedAt: 1 });
  assert.equal(companionState([done], 0).sessionId, 'done');
  const atWork = companionState([done, newer, older], 0);
  assert.equal(atWork.sessionId, 'newer');
  assert.equal(atWork.state.others, 1);
  const waiting = companionState([done, newer, asking, older], 0);
  assert.equal(waiting.sessionId, 'asking');
  assert.equal(waiting.state.mood, 'waiting');
  assert.equal(waiting.state.others, 2);
  assert.ok(!('companions' in waiting.state));
  assert.deepEqual(
    waiting.state.sessions?.map(row => row.id),
    ['asking', 'newer', 'older', 'done'],
  );
});

test('extra progress follows the two newest other runs without exposing session details', () => {
  const primary = session('first', { busy: true, updatedAt: 4 });
  const second = session('second', { busy: true, updatedAt: 3, title: 'Build', agents: [agent('main', 'running', [tool('bash', 'Bundling')], { progressPercent: 102 })], suggestions: ['private'] });
  const third = session('third', { busy: true, updatedAt: 2, agents: [agent('main', 'running')] });
  const fourth = session('fourth', { busy: true });
  const pair = companionState([second, finished('done', 'completed', 5), primary], 0).state;
  assert.deepEqual(pair.companions, [{ sessionId: 'second', title: 'Build', mood: 'running', detail: 'Bundling', activity: 'command', workers: 0, progress: 100 }]);
  for (const sessions of [
    [third, primary, second],
    [fourth, third, primary, second],
  ]) {
    const { state } = companionState(sessions, 0);
    assert.deepEqual(
      state.companions?.map(card => card.sessionId),
      ['second', 'third'],
    );
    assert.equal(state.companions?.[1]?.progress, undefined);
    assert.equal(state.others, sessions.length - 1);
  }
});

test('one worker takes the third spot across running sessions, preferring the primary team', () => {
  const primary = session('one', { busy: true, updatedAt: 3, agents: [agent('main', 'running'), agent('Builder', 'running', [tool('edit')], { progressPercent: 35.6 })] });
  const second = session('two', { busy: true, updatedAt: 2 });
  const third = session('three', { busy: true, agents: [agent('main', 'running'), agent('Builder', 'running', [tool('read')])] });
  const cards = companionState([third, second, primary], 0).state.companions;
  assert.deepEqual(
    cards?.map(card => [card.sessionId, card.workerId, card.progress]),
    [
      ['two', undefined, undefined],
      ['one', 'Builder', 36],
    ],
  );
  const other = companionState([third, second], 0).state.companions;
  assert.equal(other?.[0]?.workers, 1);
  assert.equal(other?.[1]?.sessionId, 'three');
  assert.equal(other?.[1]?.detail, 'Reading files');
  assert.equal(other?.[1]?.progress, undefined);
});

test('worker cards show only live work and disappear when the team winds down', () => {
  const main = agent('main', 'running', [tool('wait')], { progressPercent: 80 });
  const done = agent('Old', 'completed', [tool('write', 'private')], { progressPercent: 100 });
  const builder = agent('Builder', 'running', [tool('bash', 'Building\nassets')], { progressPercent: -5 });
  const waiting = agent('Planner', 'waiting', [tool('edit', 'private')], { task: 'private', progressPercent: 47 });
  const team = session('team', { busy: true, agents: [main, done, builder, waiting, agent('Writer', 'running', [{ kind: 'text', text: 'private', live: true }])] });
  const { state } = companionState([team], 0);
  assert.deepEqual(state.companions, [
    { sessionId: 'team', workerId: 'Builder', title: 'Builder', mood: 'running', activity: 'command', detail: 'Building assets', workers: 0, progress: 0 },
    { sessionId: 'team', workerId: 'Planner', title: 'Planner', mood: 'waiting', activity: undefined, detail: 'Waiting', workers: 0, progress: 47 },
  ]);
  assert.doesNotMatch(JSON.stringify(state), /private|secret/);
  const single = { ...team, agents: [main, done, builder] };
  const ended = session('past', { agents: [agent('main', 'completed', [], { endedAt: 5 }), waiting, builder] });
  for (const sessions of [[single, ended], [ended], [{ ...team, needsInput: true }], [{ ...team, busy: false }]]) {
    assert.ok(!('companions' in companionState(sessions, 0).state));
  }
});

test('unseen finishes stay visible without counting as active sessions', () => {
  const { state } = companionState([finished('older', 'completed', 7), finished('seen', 'completed', 5), session('idle'), finished('newer', 'failed', 9), finished('stopped', 'aborted', 10)], 5);
  assert.deepEqual(
    state.sessions?.map(row => [row.id, row.detail]),
    [
      ['newer', 'Stopped with an error'],
      ['older', 'Done'],
    ],
  );
  assert.equal(state.others, 0);
});

test('each session shows its own active workers without their transcripts or tool payloads', () => {
  const workers = session('team', {
    busy: true,
    agents: [
      agent('main', 'running', [tool('wait')], { progressPercent: 58 }),
      agent('Builder', 'running', [tool('bash', 'Building\nassets')]),
      agent('Reader', 'running', [tool('read')]),
      agent('Writer', 'running', [{ kind: 'text', text: 'private', live: true }]),
      agent('Planner', 'waiting', [], { task: 'private' }),
      agent('Reviewer', 'completed'),
    ],
  });
  const { state } = companionState([workers, session('question', { needsInput: true })], 0);
  const row = state.sessions![1]!;
  assert.equal(state.workers, 0);
  assert.equal(row.workers, 4);
  assert.equal(row.progress, 58);
  assert.deepEqual(row.workerDetails, ['Builder: Building assets', 'Reader: Reading files', 'Writer: Writing', 'Planner: Waiting']);
  assert.doesNotMatch(JSON.stringify(state), /private|secret/);
});

test('question labels stay generic and advice exposes only the first ordinary question', () => {
  const asking = session('asking', {
    needsInput: true,
    requests: [
      { id: 'private', method: 'input', secret: true, title: 'private', prefill: 'private' },
      { id: '2', method: 'confirm', approval: true, message: 'private' },
      { id: '3', method: 'confirm', title: 'private' },
      { id: '4', method: 'select', title: 'Pick', message: 'Which file?', options: ['A', 'B'], optionDetails: [{ description: 'private' }] },
      { id: '5', method: 'form', html: 'private' },
      { id: '6', method: 'input', message: 'private' },
    ],
  });
  const { state } = companionState([asking], 0);
  assert.equal(state.detail, 'Secret input needed');
  assert.deepEqual(state.sessions![0]!.verify, ['Secret input needed', 'Approval needed', 'Confirmation needed', 'Needs your answer', 'Needs your answer', 'Needs your answer']);
  assert.deepEqual(state.sessions![0]!.advice, { id: '4', title: 'Pick', message: 'Which file?', options: ['A', 'B'] });
  assert.doesNotMatch(JSON.stringify(state), /private/);
});

test('advice rejects stale, protected and unsupported questions, even when their ids match', () => {
  const input: UiRequest = { id: 'q', method: 'input', title: 'Name', message: 'Which name?', prefill: 'private', options: ['private'] };
  const row = (requests: UiRequest[]) => companionState([session('s', { needsInput: true, requests })], 0).state.sessions![0]!;
  const shown = row([input]);
  assert.deepEqual(shown.advice, { id: 'q', title: 'Name', message: 'Which name?' });
  assert.equal(companionAnswer(shown, row([input]), 'q', 'example'), 'example');
  for (const value of [null, 1, { confirmed: true }, '  ']) assert.throws(() => companionAnswer(shown, shown, 'q', value), /valid answer/);
  assert.throws(() => companionAnswer(shown, shown, 'old', 'example'), /changed/);
  assert.throws(() => companionAnswer(shown, row([]), 'q', 'example'), /changed/);
  assert.throws(() => companionAnswer(shown, { ...shown, id: 'other' }, 'q', 'example'), /changed/);
  assert.equal(row([input, { ...input, secret: true }]).advice, undefined);
  for (const change of [{ secret: true }, { approval: true }, { method: 'confirm' }, { method: 'editor' }, { method: 'form' }, { method: 'select', options: [] }] satisfies Partial<UiRequest>[]) {
    const current = row([{ ...input, ...change }]);
    assert.equal(current.advice, undefined);
    assert.throws(() => companionAnswer(shown, current, 'q', 'example'), /changed/);
  }
  for (const change of [{ id: 'new' }, { message: 'Which branch?' }]) {
    assert.throws(() => companionAnswer(shown, row([{ ...input, ...change }]), 'q', 'example'), /changed/);
  }
  const select: UiRequest = { ...input, method: 'select', options: ['example', 'other'] };
  const choices = row([select]);
  assert.throws(() => companionAnswer(shown, choices, 'q', 'example'), /changed/);
  assert.throws(() => companionAnswer(choices, choices, 'q', 'unknown'), /valid answer/);
  assert.equal(companionAnswer(choices, choices, 'q', 'other'), 'other');
  select.options![1] = 'new';
  assert.throws(() => companionAnswer(choices, row([select]), 'q', 'example'), /changed/);
});

test('send all accepts only the same complete list from the displayed and still idle session', () => {
  const suggestions = ['Check the layout', 'Update the tests'];
  const row = (change: Partial<CompanionSession> = {}) => companionState([{ ...finished('s', 'completed', 10), suggestions, ...change }], 0).state.sessions![0]!;
  const shown = row();
  assert.equal(companionSuggestionsPrompt(shown, row(), [...suggestions]), '1. Check the layout\n2. Update the tests');
  for (const ideas of [null, 'prompt', [suggestions[0]], [...suggestions, 'extra'], suggestions.toReversed(), ['other', suggestions[1]]]) {
    assert.throws(() => companionSuggestionsPrompt(shown, row(), ideas), /no longer available/);
  }
  for (const current of [row({ id: 'other' }), row({ busy: true }), row({ needsInput: true }), row({ requests: [{ id: 'q', method: 'confirm' }] }), row({ suggestions: suggestions.toReversed() })]) {
    assert.throws(() => companionSuggestionsPrompt(shown, current, suggestions), /no longer available/);
    assert.throws(() => companionSuggestionsPrompt(current, shown, suggestions), /no longer available/);
  }
  const single = row({ suggestions: ['Only one'] });
  assert.throws(() => companionSuggestionsPrompt(single, single, single.suggestions), /no longer available/);
});

test('finished sessions show outstanding checks, todo status, suggestions and the latest report for that run', () => {
  const report = 'Built the assets and checked the generated application bundle against the release manifest.\nAll entries matched.';
  const done = session('done', {
    agents: [agent('main', 'completed', [], { startedAt: 10, endedAt: 15 })],
    openItems: [
      { id: 'a', version: '1', kind: 'unverified', text: 'Check rendering' },
      { id: 'b', version: '1', kind: 'unverified', deferred: true, text: 'Check later' },
      { id: 'c', version: '1', kind: 'blocked', text: 'Awaiting input' },
    ],
    todos: [
      { name: 'First', tasks: [{ content: 'Build', status: 'completed' }] },
      {
        name: 'Second',
        tasks: [
          { content: 'Test', status: 'in_progress' },
          { content: 'Ship', status: 'pending' },
          { content: 'Revert', status: 'abandoned' },
        ],
      },
    ],
    suggestions: ['Add examples'],
    reports: [
      { startedAt: 10, at: 11, text: 'Starting' },
      { startedAt: 10, at: 13, text: report },
    ],
  });
  const row = companionState([done], 0).state.sessions![0]!;
  assert.deepEqual(row.verify, ['Check rendering']);
  assert.deepEqual(row.savedTodos, ['Check later']);
  assert.deepEqual(row.todos, ['Done: Build', 'In progress: Test', 'Pending: Ship', 'Abandoned: Revert']);
  assert.deepEqual(row.suggestions, ['Add examples']);
  assert.equal(row.report, report);
  const next = { ...running([], { startedAt: 20 }), reports: done.reports! };
  assert.doesNotMatch(JSON.stringify(companionState([next], 0)), /Starting|Built/);
});

test('the running tool call says the activity, and its intent the detail', () => {
  for (const [name, activity] of [
    ['read', 'reading'],
    ['grep', 'searching'],
    ['web_search', 'searching'],
    ['edit', 'editing'],
    ['bash', 'command'],
    ['browser_tab', 'browsing'],
  ] as const) {
    const { state } = companionState([running([tool(name, 'Doing it')], { activity: name })], 0);
    assert.deepEqual([state.activity, state.detail], [activity, 'Doing it'], name);
  }
  const { state } = companionState([running([tool('bash')], { activity: 'bash', progressPercent: 40 })], 0);
  assert.equal(state.detail, 'Running a command');
  assert.equal(state.progress, 40);
  assert.equal(companionState([running([{ kind: 'text', text: 'Hi', live: true }])], 0).state.activity, 'writing');
  assert.equal(companionState([running([{ ...(tool('read') as Extract<Item, { kind: 'tool' }>), status: 'done' }])], 0).state.activity, 'thinking');
});

test('workers: delegating while the orchestrator waits on them, else what a running one does', () => {
  const delegating = session('a', { busy: true, agents: [agent('main', 'running', [tool('wait')]), agent('w', 'running', [tool('edit')])] });
  assert.equal(companionState([delegating], 0).state.activity, 'delegating');
  assert.equal(companionState([delegating], 0).state.workers, 1);
  const idle = session('a', { busy: true, agents: [agent('main', 'waiting'), agent('w', 'running', [tool('edit')])] });
  assert.equal(companionState([idle], 0).state.activity, 'editing');
  assert.equal(companionState([running([tool('wait')])], 0).state.activity, 'thinking');
});

test('a finished run shows until seen; one the user stopped does not show', () => {
  assert.equal(companionState([finished('a', 'failed', 10)], 5).state.mood, 'failed');
  assert.equal(companionState([finished('a', 'completed', 10)], 5).state.mood, 'completed');
  assert.deepEqual(companionState([finished('a', 'completed', 10)], 10), { state: { mood: 'idle', title: '', detail: '', workers: 0, others: 0 } });
  assert.equal(companionState([finished('a', 'aborted', 10)], 5).state.mood, 'idle');
});

test('the window is kept inside the display', () => {
  const area = { x: -1920, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(clampCompanion({ x: 500, y: -30 }, area), { x: -260, y: 0 });
  assert.deepEqual(clampCompanion({ x: -3000, y: 2000 }, area), { x: -1920, y: 780 });
});
