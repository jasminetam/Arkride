import type { CompanionState, PetEvent } from '../shared/companion.ts';

export type Scene =
  Exclude<PetEvent['kind'], 'complete'> | 'request' | 'build' | 'inspect' | 'package' | 'deliver' | 'photo' | 'wave' | 'watch' | 'last' | 'files' | 'detective' | 'typing' | 'approval';
interface Cue {
  scene: Scene;
  until: number;
}

export interface WorkshopPlan {
  state: CompanionState;
  peak: number;
  cues: Cue[];
}

/** Each snapshot includes history. Only animate new arrivals; never drain a backlog after sleep. */
export function planWorkshop(previous: WorkshopPlan | undefined, state: CompanionState, unlocked: boolean, now: number): WorkshopPlan {
  const old = previous?.state;
  const same = old && old.project === state.project && old.sessions?.[0]?.id === state.sessions?.[0]?.id;
  const starting = state.mood === 'running' && (!same || (old.mood !== 'running' && old.mood !== 'waiting'));
  const peak = Math.max(state.workers, same && !starting ? previous.peak : 0);
  let cues = same && !starting ? previous.cues.filter(cue => cue.until > now) : [];
  let limit = 3;
  const add = (scene: Scene, ms = 1650) => {
    if (cues.at(-1)?.scene === scene) return;
    // Preserve the beat on screen, not an obsolete queue of intermediate work.
    if (cues.length >= limit) cues.length = 1;
    cues.push({ scene, until: (cues.at(-1)?.until ?? now) + ms });
  };
  if (starting) add('request', 850);
  // Main publishes a rolling log, oldest first. Avoid scanning it on every cue timeout.
  const events = state.petEvents;
  const lastId = old?.petEvents?.at(-1)?.id;
  const live = same && old.mood === 'running';
  let finished: PetEvent | undefined;
  if ((state.mood === 'waiting' || state.mood === 'failed') && old?.mood !== state.mood) cues = [];
  const recruited = state.mood === 'running' && state.workers > (same ? old.workers : 0);
  if (recruited) add('delegation', 1200);
  if (old && events && events.at(-1)?.id !== lastId) {
    for (let i = events.findLastIndex(item => item.id === lastId) + 1; i < events.length; i++) {
      const event = events[i]!;
      if ((state.project && event.project !== state.project) || event.at > now || now - event.at >= 5000) continue;
      const { kind } = event;
      if (kind === 'complete') {
        finished = event;
        continue;
      }
      if (kind === 'fail' || kind === 'limit' || kind === 'conflict') cues = [];
      add(kind, kind === 'handoff' ? 1200 : 1650);
    }
  }
  if (recruited && state.activity === 'delegating' && cues.at(-1)?.scene === 'delegation') add('build', 1700);
  if ((finished && (state.mood === 'completed' || state.mood === 'idle')) || (!events && live && state.mood === 'completed')) {
    limit = 6; // Closing sequence plus one final handoff or result.
    const result = cues.findLast(cue => cue.scene === 'handoff' || cue.scene === 'pass' || cue.scene === 'commit');
    cues = result ? [{ scene: result.scene, until: Math.min(result.until, now + 1200) }] : [];
    add('inspect', 950);
    add('package', 950);
    add('deliver', 1050);
    if (unlocked && finished && finished.at % 12 === 0) add('wave', 1500);
    add('photo', 1900);
  } else if (live && state.mood === 'running' && old.workers > 0 && state.workers === 0 && cues.length < limit) add('inspect');
  return { state, peak, cues };
}

export function workshopScene({ state, peak, cues }: WorkshopPlan): Scene | undefined {
  if (cues.length) return cues[0]!.scene;
  if (state.mood === 'waiting') return 'approval';
  if (state.mood !== 'running') return;
  if (peak > 1 && state.workers === 1) return 'last';
  if (state.activity === 'delegating' && state.workers) return 'watch';
  if (state.workers > 1) return 'build';
  switch (state.activity) {
    case 'reading':
      return 'files';
    case 'searching':
      return 'detective';
    case 'writing':
    case 'editing':
      return 'typing';
    default:
      return 'build';
  }
}
