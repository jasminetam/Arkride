import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planWorkshop, workshopScene } from '../src/renderer/companionWorkshop.ts';
import type { CompanionState, PetEvent } from '../src/shared/companion.ts';

const running: CompanionState = { mood: 'running', activity: 'editing', workers: 0, others: 0, title: 'Invoices', detail: '', project: 'a' };
const now = 12000;
function event(kind: PetEvent['kind'], at = now): PetEvent {
  return { kind, id: `${kind}-${at}`, at, project: 'a', workers: 0 };
}

test('a team distributes work, builds, waits, then watches the last worker after a successful handoff', () => {
  const team = { ...running, workers: 3 };
  const intro = planWorkshop(undefined, team, false, now);
  assert.deepEqual(
    intro.cues.map(cue => cue.scene),
    ['request', 'delegation'],
  );
  const build = planWorkshop(intro, team, false, now + 3000);
  assert.equal(workshopScene(build), 'build');
  const waiting = planWorkshop(build, { ...team, activity: 'delegating' }, false, now + 3100);
  assert.equal(workshopScene(waiting), 'watch');
  const last = { ...team, workers: 1, petEvents: [event('handoff', now + 3200)] };
  const highFive = planWorkshop(waiting, last, false, now + 3200);
  assert.equal(workshopScene(highFive), 'handoff');
  assert.equal(workshopScene(planWorkshop(highFive, last, false, now + 5000)), 'last');
  const solo = { ...running, workers: 1, project: 'b' };
  const switched = planWorkshop(highFive, solo, false, now + 5000);
  assert.equal(workshopScene(planWorkshop(switched, solo, false, now + 9000)), 'typing');
});

test('initial history, other projects and expired events do not replay; a result displaces the pending experiment', () => {
  const initial = { ...running, petEvents: [event('pass')] };
  const start = planWorkshop(undefined, initial, false, now);
  const state = { ...running, petEvents: [event('pass'), event('fail', 0), { ...event('limit'), project: 'b' }] };
  const work = planWorkshop(start, state, false, now + 1000);
  assert.equal(workshopScene(work), 'typing');
  const testRun = { ...state, petEvents: [...state.petEvents, event('test')] };
  const lab = planWorkshop(work, testRun, false, now + 1100);
  assert.equal(workshopScene(lab), 'test');
  const result = { ...state, petEvents: [...testRun.petEvents, event('fail')] };
  const failure = planWorkshop(lab, result, false, now + 1200);
  assert.equal(workshopScene(failure), 'fail');
  const repeated = planWorkshop(failure, { ...result }, false, now + 3000);
  assert.equal(workshopScene(repeated), 'typing');
});

test('delegating shows the machine before settling into watch duty and long bursts cannot starve the latest reaction', () => {
  const team: CompanionState = { ...running, workers: 2, activity: 'delegating' };
  const intro = planWorkshop(undefined, team, false, now);
  assert.deepEqual(
    intro.cues.map(cue => cue.scene),
    ['request', 'delegation', 'build'],
  );
  const waiting = planWorkshop(intro, team, false, now + 4000);
  assert.equal(workshopScene(waiting), 'watch');
  const events = Array.from({ length: 20 }, (_, index) => event(index % 2 ? 'compact' : 'test', now + 4000 + index));
  const burst = planWorkshop(waiting, { ...team, petEvents: events }, false, now + 4100);
  assert.equal(burst.cues.at(-1)?.scene, 'compact');
  assert.ok(burst.cues.at(-1)!.until < now + 9100);
});

test('successful delivery ends with a group photo and vanishes, including when the renderer slept', () => {
  const work = planWorkshop(undefined, running, false, now - 2000);
  const done: CompanionState = { ...running, mood: 'completed', petEvents: [event('complete')] };
  const locked = planWorkshop(work, done, false, now);
  assert.deepEqual(
    locked.cues.map(cue => cue.scene),
    ['inspect', 'package', 'deliver', 'photo'],
  );
  const rare = planWorkshop(work, done, true, now);
  assert.deepEqual(
    rare.cues.map(cue => cue.scene),
    ['inspect', 'package', 'deliver', 'wave', 'photo'],
  );
  const ordinary = planWorkshop(work, { ...done, petEvents: [event('complete', now - 1)] }, true, now);
  assert.ok(!ordinary.cues.some(cue => cue.scene === 'wave'));
  assert.equal(workshopScene(planWorkshop(rare, done, true, now + 60000)), undefined);
  assert.equal(workshopScene(planWorkshop(work, { ...running, mood: 'failed' }, true, now)), undefined);
});
