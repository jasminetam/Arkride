import type { CompanionState } from '../shared/companion.ts';

/** Main clears unseen finishes on focus. Use the last away snapshot for outcomes, the current one for pending work. */
export function returnBriefing(away: CompanionState, current: CompanionState, now: number) {
  const since = away.awaySince;
  if (since === undefined || current.awaySince !== undefined || now - since < 60_000) return;
  const lines: string[] = [];
  function add(count: number, label: string) {
    if (count) lines.push(`${count} ${label}`);
  }
  const live = current.sessions ?? [];
  const previous = away.sessions ?? [];
  add(live.filter(row => row.mood === 'waiting').length, 'waiting');
  add(previous.filter(row => row.mood === 'failed').length, 'failed');
  add(previous.filter(row => row.mood === 'completed').length, 'finished');
  add(live.filter(row => row.mood === 'running').length, 'running');
  let passed = 0,
    failed = 0,
    commits = 0;
  for (const event of current.petEvents ?? away.petEvents ?? []) {
    if (event.at < since) continue;
    if (event.kind === 'pass') passed++;
    if (event.kind === 'fail') failed++;
    if (event.kind === 'commit') commits++;
  }
  add(passed, passed === 1 ? 'test run passed' : 'test runs passed');
  add(failed, failed === 1 ? 'test run failed' : 'test runs failed');
  add(commits, commits === 1 ? 'commit' : 'commits');
  return lines.join(' · ') || undefined;
}
