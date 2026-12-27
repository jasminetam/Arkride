import type { AccountIdentity, Assignment, ModelChoice, SessionRouting, Settings } from './types.ts';

export function snapshotRouting({ preferredAccounts = {}, disabledAccounts = {}, fallbackModels = [] }: Settings): SessionRouting {
  return structuredClone({ preferredAccounts, disabledAccounts, fallbackModels });
}

export function effectiveRouting({ planner, workers, routing }: Assignment, settings: Settings) {
  const { preferredAccounts, disabledAccounts, fallbackModels } = routing ?? snapshotRouting(settings);
  return { planner, workers, preferredAccounts, disabledAccounts, fallbackModels };
}

function sameModel(a: ModelChoice, b: ModelChoice) {
  return a.model === b.model && a.thinking === b.thinking;
}

function sameModels(a: ModelChoice[], b: ModelChoice[]) {
  return a.length === b.length && a.every((choice, index) => sameModel(choice, b[index]!));
}

function sameAccounts(a: Record<string, AccountIdentity>, b: Record<string, AccountIdentity>) {
  const providers = Object.keys(a);
  return (
    providers.length === Object.keys(b).length &&
    providers.every(provider => {
      if (!Object.hasOwn(b, provider)) return false;
      const left = a[provider];
      const right = b[provider];
      return left.email === right.email && left.accountId === right.accountId && left.projectId === right.projectId && left.orgId === right.orgId;
    })
  );
}

function sameDisabledAccounts(a: SessionRouting['disabledAccounts'], b: SessionRouting['disabledAccounts']) {
  for (const provider of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const left = new Set(a[provider]);
    const right = new Set(b[provider]);
    if (left.size !== right.size) return false;
    for (const key of left) if (!right.has(key)) return false;
  }
  return true;
}

/** Apply Settings changes only the chatbox choices, not approval or workspace isolation. */
export function differsFromSettings({ planner, workers, workersOff, routing }: Assignment, settings: Settings): boolean {
  const { defaults } = settings;
  return (
    !sameModel(planner, defaults.planner) ||
    !sameModels(workers, defaults.workers) ||
    !!workersOff !== !!defaults.workersOff ||
    (routing !== undefined &&
      (!sameModels(routing.fallbackModels, settings.fallbackModels ?? []) ||
        !sameAccounts(routing.preferredAccounts, settings.preferredAccounts ?? {}) ||
        !sameDisabledAccounts(routing.disabledAccounts, settings.disabledAccounts ?? {})))
  );
}
