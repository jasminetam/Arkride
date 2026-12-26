import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AppSnapshot, SessionInfo } from '../shared/types.ts';
import { LIVE_LOG_LIMIT, loopbackUrls, type LiveViewAction, type LiveViewState, type TerminalState } from '../shared/live.ts';
import { Icon } from './Icon.tsx';
import { errorText } from './store.ts';
import './liveHub.css';

interface Props {
  app: AppSnapshot;
  projectId: string;
  sessionId: string;
  close: () => void;
}
type Live = NonNullable<typeof window.arkride.live>;

/** The last address opened in each session's browser pane, for the app's lifetime. */
const addresses = new Map<string, string>();
const HISTORY_LIMIT = 50;
/** URL buttons come from the end of the log, so they follow the latest server start. */
const URL_SCAN = 4000;

export function LiveHub({ app, projectId, sessionId }: Props) {
  const { live } = window.arkride;
  if (!live) return <p className="faint">The terminal and live browser run in the desktop app.</p>;
  const item = app.sessions.find(session => session.projectId === projectId && session.id === sessionId);
  if (!item) return <p className="faint">Choose a session to preview its files or manage checkpoints.</p>;
  if (item.isolated && !item.hasCopy) return <p className="faint">This session has no working copy. Send another message to create one.</p>;
  const folder = item.hasCopy ? '' : (app.projects.find(project => project.id === projectId)?.path ?? '');
  return <LiveSession key={item.id} item={item} folder={folder} live={live} />;
}

function LiveSession({ item, folder, live }: { item: SessionInfo; folder: string; live: Live }) {
  const openerRef = useRef<(url: string) => Promise<void>>(undefined);
  return (
    <div className="live-hub">
      <Terminal item={item} folder={folder} live={live} openUrl={url => void openerRef.current?.(url)} />
      <Browser id={item.id} live={live} openerRef={openerRef} />
    </div>
  );
}

function Terminal({ item, folder, live, openUrl }: { item: SessionInfo; folder: string; live: Live; openUrl: (url: string) => void }) {
  const { id } = item;
  const [term, setTerm] = useState<TerminalState | null>(null);
  const [log, setLog] = useState('');
  const [line, setLine] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const output = useRef<HTMLPreElement>(null);
  const atBottom = useRef(true);
  const history = useRef<string[]>([]);
  const position = useRef(0);

  useEffect(() => {
    let mounted = true;
    // Subscribed first: the status reply carries everything sent before it, later events append.
    const unsubscribe = live.onTerminal(event => {
      if (!mounted || event.id !== id) return;
      if ('data' in event)
        setLog(log => {
          const next = log + event.data;
          return next.length > LIVE_LOG_LIMIT ? next.slice(-LIVE_LOG_LIMIT) : next;
        });
      else setTerm(term => (term ? { ...term, running: false, exit: event.exit } : term));
    });
    void live.terminalStatus(id).then(
      state => {
        if (!mounted || !state) return;
        setTerm(state);
        setLog(state.log);
      },
      error => mounted && setError(errorText(error)),
    );
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [id, live]);
  useLayoutEffect(() => {
    if (atBottom.current && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [log]);
  const urls = useMemo(() => loopbackUrls(log.slice(-URL_SCAN)), [log]);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setPending(false);
    }
  }
  function send() {
    const text = line;
    const list = history.current;
    if (text.trim() && list.at(-1) !== text) list.push(text);
    if (list.length > HISTORY_LIMIT) list.splice(0, list.length - HISTORY_LIMIT);
    position.current = list.length;
    setLine('');
    atBottom.current = true;
    void live.terminalInput(id, text).catch(error => setError(errorText(error)));
  }
  function walk(step: number) {
    const list = history.current;
    const next = Math.min(Math.max(position.current + step, 0), list.length);
    if (next === position.current) return;
    position.current = next;
    setLine(list[next] ?? '');
  }
  const running = !!term?.running;
  const cwd = term?.cwd || folder;
  return (
    <section className="live-pane live-terminal" aria-label="Terminal">
      <div className="live-row">
        <h3>Terminal</h3>
        <span className={running ? 'live-ok' : 'faint'} role="status">
          {running ? 'Running' : (term?.exit ?? 'Off')}
        </span>
        <span className="live-actions">
          {running ? (
            <button disabled={pending} onClick={() => void run(async () => setTerm(await live.terminalStop(id)))}>
              Stop
            </button>
          ) : (
            <button
              className="primary"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  const state = await live.terminalStart(id);
                  atBottom.current = true;
                  setTerm(state);
                  setLog(state.log);
                })
              }
            >
              Start terminal
            </button>
          )}
          <button
            disabled={pending || !log}
            onClick={() =>
              void run(async () => {
                await live.terminalClear(id);
                setLog('');
              })
            }
          >
            Clear
          </button>
        </span>
      </div>
      <p className="faint live-folder">
        {item.hasCopy ? 'Isolated copy' : 'Shared project'}
        {cwd && (
          <>
            {' · '}
            <code>{cwd}</code>
          </>
        )}
      </p>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <pre
        ref={output}
        className="live-output"
        aria-label="Terminal output"
        tabIndex={0}
        onScroll={event => {
          const node = event.currentTarget;
          atBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 8;
        }}
      >
        {log}
      </pre>
      {urls.length > 0 && (
        <div className="live-row live-urls">
          {urls.map(url => (
            <button key={url} onClick={() => openUrl(url)}>
              Open {url}
            </button>
          ))}
        </div>
      )}
      <input
        className="live-command"
        aria-label="Terminal command"
        placeholder={running ? 'Type a command and press Enter' : 'Start the terminal to run commands'}
        spellCheck={false}
        autoComplete="off"
        disabled={!running}
        value={line}
        onChange={event => setLine(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            send();
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            walk(event.key === 'ArrowUp' ? -1 : 1);
          }
        }}
      />
      <p className="faint">Runs a shell in this folder with your permissions. No TTY: interactive prompts and full-screen programs won’t work.</p>
    </section>
  );
}

/** Another modal over Missions, such as a confirmation, would sit under the native view. */
function covering(own: Element | null) {
  for (const dialog of document.querySelectorAll('dialog[open]')) if (dialog !== own) return true;
  return false;
}

function Browser({ id, live, openerRef }: { id: string; live: Live; openerRef: RefObject<((url: string) => Promise<void>) | undefined> }) {
  const [state, setState] = useState<LiveViewState | null>(null);
  const [active, setActive] = useState(false);
  const [address, setAddress] = useState(addresses.get(id) ?? '');
  const [covered, setCovered] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const placeholder = useRef<HTMLDivElement>(null);
  const editing = useRef(false);
  const { call } = window.arkride;

  async function act(action: LiveViewAction) {
    setError('');
    try {
      setState(await live.view(action));
    } catch (error) {
      setError(errorText(error));
    }
  }
  async function navigate(input: string) {
    const typed = input.trim();
    const url = /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `http://${typed}`;
    setError('');
    try {
      const next = await live.view({ type: 'navigate', url });
      setState(next);
      addresses.set(id, next.url || url);
      setAddress(next.url || url);
      setActive(true);
    } catch (error) {
      setError(errorText(error));
    }
  }
  openerRef.current = navigate;

  useEffect(() => {
    let mounted = true;
    const unsubscribe = live.onView(next => {
      if (!mounted) return;
      setState(next);
      if (next.url && addresses.has(id)) {
        addresses.set(id, next.url);
        if (!editing.current) setAddress(next.url);
      }
    });
    // The view is shared by every session: hide it until this one's page is back.
    void live.view({ type: 'hide' }).then(
      current => {
        if (!mounted) return;
        setState(current);
        const remembered = addresses.get(id);
        if (!remembered) return;
        if (current.url === remembered) setActive(true);
        else void navigate(remembered);
      },
      error => mounted && setError(errorText(error)),
    );
    void call('previewStatus', id).then(
      status => mounted && status?.running && setPreview(status.url),
      () => {},
    );
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [call, id, live]);

  useEffect(() => {
    const own = placeholder.current?.closest('dialog') ?? null;
    const update = () => setCovered(covering(own));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = placeholder.current;
    if (!active || covered || !node) return;
    let frame = 0;
    const place = () => {
      frame = 0;
      const { x, y, width, height } = node.getBoundingClientRect();
      void live.view({ type: 'show', rect: { x, y, width, height } }).then(setState, error => setError(errorText(error)));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, true);
      void live.view({ type: 'hide' }).catch(() => {});
    };
  }, [active, covered, live]);

  const shown = active ? state : null;
  const url = shown?.url ?? '';
  const blocked = shown?.blocked;
  return (
    <section className="live-pane live-browser" aria-label="Browser">
      <div className="live-row live-toolbar">
        <button className="icon-button" aria-label="Back" title="Back" disabled={!shown?.canGoBack} onClick={() => void act({ type: 'back' })}>
          <Icon name="back" />
        </button>
        <button className="icon-button" aria-label="Forward" title="Forward" disabled={!shown?.canGoForward} onClick={() => void act({ type: 'forward' })}>
          <Icon name="chevron" />
        </button>
        {shown?.loading ? (
          <button className="icon-button" aria-label="Stop" title="Stop" onClick={() => void act({ type: 'stop' })}>
            <Icon name="close" />
          </button>
        ) : (
          <button className="icon-button" aria-label="Reload" title="Reload" disabled={!url} onClick={() => void act({ type: 'reload' })}>
            <Icon name="refresh" />
          </button>
        )}
        <input
          className="live-address"
          aria-label="Address"
          placeholder="http://localhost:5173"
          spellCheck={false}
          autoComplete="off"
          value={address}
          onFocus={() => (editing.current = true)}
          onBlur={() => (editing.current = false)}
          onChange={event => setAddress(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || !address.trim()) return;
            event.preventDefault();
            void navigate(address);
          }}
        />
        {preview && <button onClick={() => void navigate(preview)}>Use preview</button>}
        {url && (
          <button className="icon-button" aria-label="Open in browser" title="Open in browser" onClick={() => void call('openLink', url)}>
            <Icon name="external" />
          </button>
        )}
      </div>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {shown?.error && (
        <p className="error-text" role="status">
          {shown.error}
        </p>
      )}
      {blocked && (
        <div className="live-row warn-text" role="status">
          <span className="live-blocked">
            Blocked <code>{blocked}</code>
          </span>
          <button onClick={() => void call('openLink', blocked)}>Open in system browser</button>
        </div>
      )}
      <div ref={placeholder} className="live-view">
        {!active && <p className="faint">Start your dev server in the terminal, then open its local address.</p>}
        {active && covered && <p className="faint">The page is hidden while a dialog is open.</p>}
      </div>
    </section>
  );
}
