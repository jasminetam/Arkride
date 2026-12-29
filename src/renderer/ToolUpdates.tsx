import { useRef, useState } from 'react';
import type { ToolUpdate } from '../shared/types.ts';
import { errorText, useStore } from './store.ts';
import { availableIds, versionText } from './updateRows.ts';

const KIND = { mcp: 'MCP', omp: 'CLI', plugin: 'Plugin' };
const SCOPE = { user: 'All projects', project: 'This project' };
const STATUS = { current: 'Up to date', manual: 'Manual', error: 'Error', updated: 'Updated' };

interface Props {
  projectId: string | null;
  disabled: boolean;
  onUpdating: (updating: boolean) => void;
}

export function ToolUpdates({ projectId, disabled, onUpdating }: Props) {
  const project = useStore(state => state.app!.projects.find(entry => entry.id === projectId));
  const [rows, setRows] = useState<ToolUpdate[] | null>(null);
  const [pending, setPending] = useState('');
  const [problem, setProblem] = useState('');
  const busy = useRef(false);
  const locked = disabled || !!pending;
  const available = rows ? availableIds(rows) : [];

  async function run(ids: string[] | null) {
    if (busy.current || disabled) return;
    busy.current = true;
    if (ids) onUpdating(true);
    setPending(ids ? 'Updating…' : 'Checking…');
    setProblem('');
    try {
      setRows(await window.arkride.call('toolUpdates', projectId, ids));
    } catch (error) {
      setRows(null);
      setProblem(errorText(error));
    } finally {
      busy.current = false;
      setPending('');
      if (ids) onUpdating(false);
    }
  }

  return (
    <section className="tool-updates" aria-label="Tool updates">
      <div>
        <h3 className="settings-heading">MCP servers, omp and plugins</h3>
        <p className="faint">{project ? `Includes global tools and tools for ${project.name}.` : 'Global tools only. Select a project to include its servers.'} Updates apply immediately.</p>
      </div>
      <div className="row">
        <button type="button" className={available.length ? '' : 'primary'} disabled={locked} onClick={() => void run(null)}>
          Check for updates
        </button>
        <button type="button" className="primary" disabled={locked || !available.length} onClick={() => void run(available)}>
          Update all
        </button>
        <span role="status" className="faint">
          {pending || (rows && (rows.length ? `${available.length} available` : 'No tools found'))}
        </span>
      </div>
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      {rows && rows.length > 0 && (
        <div className="settings-group">
          {rows.map(row => {
            const version = versionText(row);
            const scope = row.scope && SCOPE[row.scope];
            return (
              <div key={row.id} className="tool-update">
                <div className="mcp-info">
                  <strong>{row.name}</strong>
                  <span className="faint">
                    {KIND[row.kind]}
                    {scope && ` · ${scope}`}
                    {version && (
                      <>
                        {' '}
                        · <code>{version}</code>
                      </>
                    )}
                  </span>
                </div>
                {row.status === 'available' ? (
                  <button type="button" disabled={locked} aria-label={`Update ${row.name}${scope ? ` (${scope})` : ''}`} onClick={() => void run([row.id])}>
                    Update
                  </button>
                ) : (
                  <span className={row.status === 'error' ? 'error-text' : 'faint'}>{STATUS[row.status]}</span>
                )}
                {row.detail && <p className={row.status === 'error' ? 'error-text' : 'faint'}>{row.detail}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
