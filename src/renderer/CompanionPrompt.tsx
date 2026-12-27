import { useLayoutEffect, useRef, useState } from 'react';
import type { CompanionRow } from '../shared/companion.ts';
import { Icon } from './Icon.tsx';

export function CompanionPrompt({ target, files, close }: { target?: CompanionRow; files: File[]; close: () => void }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const tooMany = files.length > 32;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useLayoutEffect(() => {
    field.current?.focus();
  }, []);
  async function draft() {
    if (busy || tooMany || (!text.trim() && !files.length)) return;
    setBusy(true);
    try {
      await window.companion!.draft(text, files, target?.id);
      close();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }
  return (
    <section
      className="sessions quick-prompt"
      aria-label="Quick prompt"
      onKeyDown={event => {
        if (event.key === 'Escape' && !busy) close();
      }}
    >
      <header>
        <strong>Quick prompt</strong>
        <button className="icon-button" disabled={busy} aria-label="Cancel" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="session-scroll">
        <div className="ellipsis faint" title={target?.title}>
          {target?.title || 'Current Arkride composer'}
        </div>
        {tooMany ? (
          <div role="alert" className="error-text">
            Cancel and drop up to 32 files at once.
          </div>
        ) : (
          files.map((file, i) => (
            <div className="row" key={i}>
              <Icon name="attach" />
              <span className="ellipsis">{file.name}</span>
            </div>
          ))
        )}
        <textarea
          ref={field}
          rows={2}
          aria-label="Prompt"
          placeholder="What needs doing?"
          maxLength={65536}
          value={text}
          disabled={busy}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void draft();
            }
          }}
        />
        {failed && (
          <div className="error-text" role="alert">
            Could not open draft. Check the session and files.
          </div>
        )}
      </div>
      <footer>
        <button className="primary open-session" disabled={busy || tooMany || (!text.trim() && !files.length)} onClick={draft}>
          <Icon name="external" /> Review in Arkride
        </button>
      </footer>
    </section>
  );
}
