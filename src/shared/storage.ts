export type StorageKind = 'temporary' | 'snapshots';

/** Logical bytes. Eligible amounts are subsets, not additional storage. */
export interface StorageUsage {
  snapshots: number;
  copies: number;
  sessions: number;
  other: number;
  temporary: number;
  eligibleTemporary: number;
  eligibleSnapshots: number;
  incomplete: boolean;
}
