import { snapshotRouting } from '../shared/sessionRouting.ts';
import type { Assignment, ModelChoice, Settings } from '../shared/types.ts';

/** Keep permissions and the workspace choice independent of model settings. */
export function applyModelSettings(assignment: Assignment, settings: Settings): Assignment {
  const { planner, workers, workersOff } = structuredClone(settings.defaults);
  return { ...assignment, planner, workers, workersOff, routing: snapshotRouting(settings) };
}

/** Editing a provider in place must not change which fallback runs first. */
export function changeFallback(fallbacks: ModelChoice[], provider: string, choice: ModelChoice) {
  const index = fallbacks.findIndex(entry => entry.model.startsWith(`${provider}/`));
  if (index < 0) return choice.model ? [...fallbacks, choice] : fallbacks;
  return choice.model ? fallbacks.with(index, choice) : fallbacks.toSpliced(index, 1);
}
