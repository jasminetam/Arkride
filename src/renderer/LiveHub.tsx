import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { AppSnapshot } from '../shared/types.ts';
import { LIVE_LOG_LIMIT, loopbackUrls, type LiveRect, type LiveRoots, type LiveViewAction, type LiveViewState, type ServeState, type TerminalState } from '../shared/live.ts';
import { Icon } from './Icon.tsx';
import { errorText } from './store.ts';
import './liveHub.css';

interface Props {
  app: AppSnapshot;
  projectId: string;
  sessionId: string;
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
  return <LiveSession key={item.id} id={item.id} live={live} />;
}

/** One action at a time, with its failure shown next to the controls that started it. */
function useRun() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<unknown>) {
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
  return { pending, error, setError, run };
}

interface TerminalModel {
  term: TerminalState | null;
  log: string;
  setLog: (log: string) => void;
  /** Replaces the state and output with what main returned; null when no terminal runs. */
  show: (state: TerminalState | null) => void;
  error: string;
}

/** The session's terminal as main reports it, with output appended as it arrives. */
function useTerminal(id: string, live: Live): TerminalModel {
  const [term, setTerm] = useState<TerminalState | null>(null);
  const [log, setLog] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let mounted = true;
    // Subscribed first: the status reply carries everything sent before it, later events append.
    const unsubscribe = live.onTerminal(event => {
      if (!mounted || event.id !== id) return;
      if ('data' in event) {
        setLog(log => {
          const next = log + event.data;
          return next.length > LIVE_LOG_LIMIT ? next.slice(-LIVE_LOG_LIMIT) : next;
        });
        return;
      }
      setTerm(term => (term ? { ...term, running: false, exit: event.exit } : term));
      // The exit of a shell replaced after a folder change can arrive after its successor started.
      void live.terminalStatus(id).then(
        state => mounted && state && setTerm(state),
        () => {},
      );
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
  function show(state: TerminalState | null) {
    setTerm(state);
    setLog(state?.log ?? '');
  }
  return { term, log, setLog, show, error };
}

/** What the folder row and the terminal can ask of the browser pane. */
interface BrowserControl {
  open: (url: string) => Promise<void>;
  /** Hides the page and forgets the session's address when the page comes from `origin`. */
  forget: (origin: string) => void;
}

function LiveSession({ id, live }: { id: string; live: Live }) {
  const terminal = useTerminal(id, live);
  const browserRef = useRef<BrowserControl>(undefined);
  const [roots, setRoots] = useState<LiveRoots | null>(null);
  const [serve, setServe] = useState<ServeState | null>(null);
  const { pending, error, setError, run } = useRun();

  useEffect(() => {
    let mounted = true;
    void Promise.all([live.roots(id), live.serveStatus(id)]).then(
      ([found, serving]) => {
        if (!mounted) return;
        setRoots(found);
        setServe(serving);
      },
      error => mounted && setError(errorText(error)),
    );
    return () => {
      mounted = false;
    };
  }, [id, live, setError]);

  const selected = roots?.roots.find(root => root.relative === roots.selected);
  const found = roots?.roots.filter(root => root.relative).length ?? 0;
  /** Main stopped the terminal and the static server of the old folder; a running terminal follows the session to the new one. */
  async function moved(next: LiveRoots | null) {
    if (!next) return;
    const restart = terminal.term?.running;
    const served = serve;
    setRoots(next);
    const serving = await live.serveStatus(id);
    setServe(serving);
    // A page of the static server that just stopped can only fail from now on.
    if (served && !serving) browserRef.current?.forget(new URL(served.url).origin);
    terminal.show(restart ? await live.terminalStart(id) : await live.terminalStatus(id));
  }
  async function runCommand(command: string) {
    if (!terminal.term?.running) terminal.show(await live.terminalStart(id));
    await live.terminalInput(id, command);
  }
  return (
    <div className="live-session">
      <section className="live-roots" aria-label="App folder">
        <div className="live-row">
          <label className="live-root-choice">
            App folder
            <select aria-label="App folder" value={roots?.selected ?? ''} disabled={!roots || pending} onChange={event => void run(async () => moved(await live.selectRoot(id, event.target.value)))}>
              {roots?.roots.map(root => (
                <option key={root.relative} value={root.relative}>
                  {`${root.nested ? '\u2003↳ ' : ''}${root.relative || 'Project folder'}${root.kinds.length ? ` · ${root.kinds.join(', ')}` : ''}`}
                </option>
              ))}
            </select>
          </label>
          <button disabled={pending} onClick={() => void run(async () => moved(await live.pickRoot(id)))}>
            Choose…
          </button>
          <button className="icon-button" aria-label="Rescan" title="Rescan" disabled={pending} onClick={() => void run(async () => setRoots(await live.roots(id)))}>
            <Icon name="refresh" />
          </button>
        </div>
        {found > 1 && <p className="faint">Found {found} app folders. Pick the one you’re working on.</p>}
        {selected && (
          <div className="live-row">
            {selected.commands.map(command => (
              <button key={command} disabled={pending} onClick={() => void run(() => runCommand(command))}>
                Run <code>{command}</code>
              </button>
            ))}
            {serve ? (
              <>
                <span className="live-ok" role="status">
                  Serving <code>{serve.url}</code>
                </span>
                <button disabled={pending} onClick={() => void run(async () => setServe(await live.serveStop(id)))}>
                  Stop serving
                </button>
              </>
            ) : (
              selected.static && (
                <button
                  disabled={pending}
                  onClick={() =>
                    void run(async () => {
                      const state = await live.serveStart(id);
                      setServe(state);
                      await browserRef.current?.open(state.url);
                    })
                  }
                >
                  Serve folder
                </button>
              )
            )}
            {!selected.commands.length && !selected.static && <p className="faint">No start command found here. Use the terminal, or choose another folder.</p>}
          </div>
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
      </section>
      <div className="live-hub">
        <Browser id={id} live={live} controlRef={browserRef} />
        <Terminal id={id} live={live} terminal={terminal} cwd={selected?.path ?? terminal.term?.cwd ?? ''} openUrl={url => void browserRef.current?.open(url)} />
      </div>
    </div>
  );
}

function Terminal({ id, live, terminal, cwd, openUrl }: { id: string; live: Live; terminal: TerminalModel; cwd: string; openUrl: (url: string) => void }) {
  const { term, log, setLog, show } = terminal;
  const [line, setLine] = useState('');
  const { pending, error, setError, run } = useRun();
  const output = useRef<HTMLPreElement>(null);
  const atBottom = useRef(true);
  const history = useRef<string[]>([]);
  const position = useRef(0);

  useLayoutEffect(() => {
    if (atBottom.current && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [log]);
  const urls = useMemo(() => loopbackUrls(log.slice(-URL_SCAN)), [log]);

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
  const shown = error || terminal.error;
  return (
    <section className="live-pane live-terminal" aria-label="Terminal">
      <div className="live-row">
        <h3>Terminal</h3>
        <span className={running ? 'live-ok' : 'faint'} role="status">
          {running ? 'Running' : (term?.exit ?? 'Off')}
        </span>
        <span className="live-actions">
          {running ? (
            <button disabled={pending} onClick={() => void run(async () => show(await live.terminalStop(id)))}>
              Stop
            </button>
          ) : (
            <button
              className="primary"
              disabled={pending}
              onClick={() =>
                void run(async () => {
                  atBottom.current = true;
                  show(await live.terminalStart(id));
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
      {cwd && (
        <p className="faint live-folder">
          <code>{cwd}</code>
        </p>
      )}
      {shown && (
        <p className="error-text" role="alert">
          {shown}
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

/** Page overlays drawn outside dialogs and popovers: the error and notice toasts. */
const OVERLAYS = '.error-bar, .notice-bar';

/**
 * The native view draws over all page content, so it hides while anything floats above its rect:
 * any dialog, such as Missions, Settings or the sidebar drawer, or an open popover or toast that overlaps it.
 */
function covering(rect: LiveRect | null) {
  if (document.querySelector('dialog[open]')) return true;
  if (!rect) return false;
  for (const element of document.querySelectorAll(`:popover-open, ${OVERLAYS}`)) {
    const box = element.getBoundingClientRect();
    if (box.width && box.height && box.left < rect.x + rect.width && box.right > rect.x && box.top < rect.y + rect.height && box.bottom > rect.y) return true;
  }
  return false;
}

function Browser({ id, live, controlRef }: { id: string; live: Live; controlRef: RefObject<BrowserControl | undefined> }) {
  const [state, setState] = useState<LiveViewState | null>(null);
  const [active, setActive] = useState(false);
  const [address, setAddress] = useState(addresses.get(id) ?? '');
  const [covered, setCovered] = useState(false);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const placeholder = useRef<HTMLDivElement>(null);
  // The rect the page was last placed at, which overlays are tested against.
  const placed = useRef<LiveRect | null>(null);
  const recheck = useRef(() => {});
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
  const navigate = useCallback(
    async (input: string) => {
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
    },
    [id, live],
  );
  controlRef.current = {
    open: navigate,
    forget(origin) {
      const current = state?.url || addresses.get(id);
      if (!current || !URL.canParse(current) || new URL(current).origin !== origin) return;
      addresses.delete(id);
      setAddress('');
      // Hiding follows from the placement effect's cleanup.
      setActive(false);
    },
  };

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
  }, [call, id, live, navigate]);

  useEffect(() => {
    let frame = 0;
    const evaluate = () => {
      frame = 0;
      setCovered(covering(placed.current));
    };
    // Anchored popovers take their final position only after the frame that opened them.
    const update = () => {
      if (!frame) frame = requestAnimationFrame(evaluate);
    };
    recheck.current = update;
    evaluate();
    const observer = new MutationObserver(update);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'popover', 'class', 'style'] });
    // Popovers fire toggle on themselves without bubbling.
    document.addEventListener('toggle', update, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('toggle', update, true);
      recheck.current = () => {};
    };
  }, []);

  useEffect(() => {
    const node = placeholder.current;
    if (!active) placed.current = null;
    if (!active || covered || !node) return;
    let frame = 0;
    // The native view draws over everything, so it covers only the part of its box the scrolling pane shows.
    const scroller = node.closest<HTMLElement>('.live-stage-body');
    const place = () => {
      frame = 0;
      let { left, top, right, bottom } = node.getBoundingClientRect();
      if (scroller) {
        const pane = scroller.getBoundingClientRect();
        const paneLeft = pane.left + scroller.clientLeft;
        const paneTop = pane.top + scroller.clientTop;
        left = Math.max(left, paneLeft);
        top = Math.max(top, paneTop);
        right = Math.min(right, paneLeft + scroller.clientWidth);
        bottom = Math.min(bottom, paneTop + scroller.clientHeight);
      }
      const rect = right > left && bottom > top ? { x: left, y: top, width: right - left, height: bottom - top } : null;
      placed.current = rect;
      void live.view(rect ? { type: 'show', rect } : { type: 'hide' }).then(setState, error => setError(errorText(error)));
      recheck.current();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    // The pane also moves without changing size, when the sidebar is resized, hidden or shown.
    const stage = node.closest('.stage');
    if (stage) observer.observe(stage);
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('transitionend', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('transitionend', schedule);
      void live.view({ type: 'hide' }).catch(() => {});
    };
  }, [active, covered, live]);

  // While covered nothing places the page, so overlays moving or scrolling are checked against the last rect.
  useEffect(() => {
    if (!covered) return;
    const update = () => recheck.current();
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, true);
    };
  }, [covered]);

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
        {!active && <p className="faint">Serve the folder, or start your dev server in the terminal and open its local address.</p>}
        {active && covered && <p className="faint">The page is hidden while something is open over it.</p>}
      </div>
    </section>
  );
}
