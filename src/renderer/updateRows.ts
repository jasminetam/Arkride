import type { ToolUpdate } from '../shared/types.ts';

export function availableIds(rows: ToolUpdate[]) {
  return rows.filter(row => row.status === 'available').map(row => row.id);
}

export function versionText({ current, latest }: ToolUpdate) {
  if (!current) return latest ? `Latest: ${latest}` : '';
  return latest && latest !== current ? `${current} → ${latest}` : current;
}
