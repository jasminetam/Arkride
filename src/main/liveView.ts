import { type BrowserWindow, type Session, session, WebContentsView } from 'electron';
import { isLoopbackUrl, type LiveRect, type LiveViewAction, type LiveViewState } from '../shared/live.ts';

/** Not `persist:`: nothing the page stores outlives the app. */
const PARTITION = 'arkride-live';
const guarded = new WeakSet<Session>();

/** The page cannot ask for the camera, files on disk or anything else, and downloads nothing. */
function guardSession() {
  const live = session.fromPartition(PARTITION);
  if (guarded.has(live)) return;
  guarded.add(live);
  live.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  live.setPermissionCheckHandler(() => false);
  live.on('will-download', event => event.preventDefault());
}

function validRect(rect: LiveRect) {
  return !!rect && [rect.x, rect.y, rect.width, rect.height].every(value => typeof value === 'number' && Number.isFinite(value) && value >= 0);
}

export interface LiveView {
  act(action: LiveViewAction): Promise<LiveViewState>;
  hide(): void;
  destroy(): void;
}

/** One browser per window, over the page, for the project's local server only. Made on first use. */
export function createLiveView(window: BrowserWindow, emit: (state: LiveViewState) => void): LiveView {
  let view: WebContentsView | undefined;
  let attached = false;
  let error: string | undefined;
  let blocked: string | undefined;

  function state(): LiveViewState {
    if (!view) return { url: '', title: '', loading: false, canGoBack: false, canGoForward: false };
    const contents = view.webContents;
    const history = contents.navigationHistory;
    return {
      url: contents.getURL(),
      title: contents.getTitle(),
      loading: contents.isLoading(),
      canGoBack: history.canGoBack(),
      canGoForward: history.canGoForward(),
      ...(error && { error }),
      ...(blocked && { blocked }),
    };
  }

  const changed = () => emit(state());

  function block(url: string) {
    blocked = url;
    changed();
  }

  function load(contents: Electron.WebContents, url: string) {
    error = undefined;
    blocked = undefined;
    // A failure arrives as `did-fail-load`.
    contents.loadURL(url).catch(() => {});
  }

  function ensure() {
    if (view) return view;
    guardSession();
    const created = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: PARTITION } });
    created.setBackgroundColor('#ffffff');
    const contents = created.webContents;
    const guard = (event: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
      if (!event.isMainFrame || isLoopbackUrl(event.url)) return;
      event.preventDefault();
      block(event.url);
    };
    contents.on('will-navigate', guard);
    contents.on('will-redirect', guard);
    contents.setWindowOpenHandler(({ url }) => {
      if (isLoopbackUrl(url)) load(contents, url);
      else block(url);
      return { action: 'deny' };
    });
    contents.on('did-start-loading', () => {
      error = undefined;
      changed();
    });
    contents.on('did-stop-loading', changed);
    contents.on('did-navigate', changed);
    contents.on('did-navigate-in-page', changed);
    contents.on('page-title-updated', changed);
    contents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      // -3 is a load that another one replaced.
      if (!isMainFrame || code === -3) return;
      error = `${description} (${url})`;
      changed();
    });
    view = created;
    return created;
  }

  return {
    async act(action: LiveViewAction): Promise<LiveViewState> {
      switch (action?.type) {
        case 'show': {
          if (!validRect(action.rect)) throw new Error('Invalid view area.');
          const shown = ensure();
          const zoom = window.webContents.getZoomFactor();
          const { x, y, width, height } = action.rect;
          if (!attached) {
            window.contentView.addChildView(shown);
            attached = true;
          }
          shown.setBounds({ x: Math.round(x * zoom), y: Math.round(y * zoom), width: Math.round(width * zoom), height: Math.round(height * zoom) });
          shown.setVisible(true);
          break;
        }
        case 'hide':
          view?.setVisible(false);
          break;
        case 'navigate':
          if (!isLoopbackUrl(action.url)) throw new Error('Only local addresses (127.0.0.1, localhost) open here.');
          load(ensure().webContents, action.url);
          break;
        case 'back':
          view?.webContents.navigationHistory.goBack();
          break;
        case 'forward':
          view?.webContents.navigationHistory.goForward();
          break;
        case 'reload':
          view?.webContents.reload();
          break;
        case 'stop':
          view?.webContents.stop();
          break;
        default:
          throw new Error('Unknown action');
      }
      return state();
    },
    hide() {
      view?.setVisible(false);
    },
    destroy() {
      view?.webContents.close();
      view = undefined;
    },
  };
}
