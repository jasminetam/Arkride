import { useEffect, useRef, useState } from 'react';
import type { StorageKind, StorageUsage } from '../shared/storage.ts';
import { askDialog } from './dialogQueue.ts';
import { errorText } from './store.ts';

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB', 'TiB', 'PiB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }
  return `${Number(value.toFixed(1))} ${units[index]}`;
}

export function StorageSettings({ active }: { active: boolean }) {
  const started = useRef(false);
  const [usage, setUsage] = useState<StorageUsage>();
  const [progress, setProgress] = useState('');
  const [problem, setProblem] = useState('');

  async function measure(kind?: StorageKind) {
    setProblem('');
    setProgress(kind ? 'Cleaning up…' : 'Measuring storage…');
    try {
      setUsage(await (kind ? window.arkride.call('cleanStorage', kind) : window.arkride.call('storageUsage')));
    } catch (error) {
      setUsage(undefined);
      setProblem(errorText(error));
    } finally {
      setProgress('');
    }
  }

  useEffect(() => {
    if (active && !started.current) {
      started.current = true;
      void measure();
    }
  }, [active]);

  function cleanup(kind: StorageKind, label: string, bytes: number) {
    const clean = async () => {
      const choice = await askDialog({ message: `Permanently delete ${label.toLowerCase()} (${size(bytes)})?`, buttons: ['Cancel', 'Delete'], primary: 1 });
      if (choice === 1) await measure(kind);
    };
    return (
      <div className="row">
        <div className="spacer">
          <strong>{label}</strong>
          <p className="faint">{size(bytes)} reclaimable</p>
        </div>
        <button type="button" aria-label={`Clean up ${label.toLowerCase()}`} disabled={!bytes || !!progress} onClick={clean}>
          Clean up
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="row">
        <h3 className="spacer">
          <span role="status">{progress || (usage ? `${size(usage.snapshots + usage.copies + usage.sessions + usage.other + usage.temporary)} in Arkride files` : 'Storage usage')}</span>
        </h3>
        <button type="button" disabled={!!progress} onClick={() => void measure()}>
          Refresh
        </button>
      </div>
      {problem && (
        <p className="error-text" role="alert">
          {problem}
        </p>
      )}
      {usage && (
        <>
          {usage.incomplete && (
            <p className="warn-text" role="alert">
              Some files could not be checked. Sizes are partial.
            </p>
          )}
          <dl className="storage-sizes">
            <dt>Private snapshots</dt>
            <dd>{size(usage.snapshots)}</dd>
            <dt>Working copies</dt>
            <dd>{size(usage.copies)}</dd>
            <dt>Sessions</dt>
            <dd>{size(usage.sessions)}</dd>
            <dt>Other profile files</dt>
            <dd>{size(usage.other)}</dd>
            <dt>Temporary files outside the profile</dt>
            <dd>{size(usage.temporary)}</dd>
          </dl>
          <div className="settings-group">
            {cleanup('temporary', 'Stale temporary files', usage.eligibleTemporary)}
            {cleanup('snapshots', 'Unused private snapshots', usage.eligibleSnapshots)}
          </div>
          <p className="faint">Cleanup keeps your projects, sessions and working copies, including archived copies.</p>
        </>
      )}
    </>
  );
}
