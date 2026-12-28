import type { StorageKind, StorageUsage } from '../shared/storage.ts';

interface Maintenance {
  ready: Promise<void>;
  measure(): Promise<StorageUsage>;
  cleanTemporary(): Promise<void>;
  cleanSnapshots(): Promise<void>;
}

export function storageHandlers(maintenance: Maintenance) {
  let running: Promise<StorageUsage> | undefined;

  function run(clean?: () => Promise<void>) {
    if (running) {
      // A read can share the fresh totals, but must never stand in for a requested cleanup.
      if (clean) throw new Error('Storage is busy. Try again when the current operation finishes.');
      return running;
    }
    running = maintenance.ready
      .then(clean)
      .then(maintenance.measure)
      .finally(() => {
        running = undefined;
      });
    return running;
  }

  return {
    async storageUsage() {
      if (arguments.length !== 0) throw new Error('Storage usage takes no arguments.');
      return run();
    },
    async cleanStorage(kind: StorageKind) {
      if (arguments.length !== 1 || (kind !== 'temporary' && kind !== 'snapshots')) throw new Error('Invalid storage cleanup request.');
      return run(kind === 'temporary' ? maintenance.cleanTemporary : maintenance.cleanSnapshots);
    },
  };
}
