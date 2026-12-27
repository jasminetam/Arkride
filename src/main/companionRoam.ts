import { BrowserWindow } from 'electron';
import { GUEST_SIZE, PETS, roamPosition, roamRoute, type RoamingPet } from './companionRoamRoute.ts';

const GREETING_MS = 3200;
const FRAME_MS = 1000 / 30;

/** Guests have no preload. The only renderer signal is a direction or greeting at a change of phase. */
export class CompanionRoam {
  #windows: BrowserWindow[] = [];
  #timer?: NodeJS.Timeout;
  #ready = false;
  #area: Electron.Rectangle;
  #anchor: Electron.Point;

  constructor(page: string, favourite: RoamingPet, area: Electron.Rectangle, anchor: Electron.Point) {
    this.#area = area;
    this.#anchor = anchor;
    const loads: Promise<void>[] = [];
    for (const guest of PETS) {
      if (guest === favourite) continue;
      const window = new BrowserWindow({
        x: area.x,
        y: area.y,
        width: GUEST_SIZE,
        height: GUEST_SIZE,
        show: false,
        transparent: true,
        backgroundColor: '#00000000',
        frame: false,
        hasShadow: false,
        resizable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: false,
        title: 'Arkride guest',
        webPreferences: { sandbox: true, contextIsolation: true },
      });
      this.#windows.push(window);
      window.setIgnoreMouseEvents(true);
      if (process.platform === 'darwin') window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      window.webContents.once('render-process-gone', () => this.destroy());
      window.once('closed', () => this.destroy());
      loads.push(window.loadFile(page, { query: { guest } }));
    }
    void Promise.all(loads)
      .then(() => {
        if (!this.#windows.length) return;
        this.#ready = true;
        this.#begin();
        for (const window of this.#windows) window.showInactive();
      })
      .catch(() => this.destroy());
  }

  destroy() {
    clearTimeout(this.#timer);
    this.#ready = false;
    for (const window of this.#windows.splice(0)) if (!window.isDestroyed()) window.destroy();
  }

  relocate(area: Electron.Rectangle, anchor: Electron.Point) {
    this.#area = area;
    this.#anchor = anchor;
    if (this.#ready) this.#begin();
  }

  #begin() {
    clearTimeout(this.#timer);
    const route = roamRoute(this.#area, this.#anchor, 0);
    const homes = route.shift()!;
    this.#windows.forEach((window, i) => window.setBounds({ ...homes[i]!, width: GUEST_SIZE, height: GUEST_SIZE }));
    this.#walk(homes, route, 0);
  }

  #pose(window: BrowserWindow, pose: 'home' | 'visit' | 'left' | 'right') {
    void window.webContents.executeJavaScript(`location.replace('#${pose}')`).catch(() => this.destroy());
  }

  #walk(from: Electron.Point[], route: Electron.Point[][], round: number) {
    const returning = route.length === 0;
    if (returning) route = roamRoute(this.#area, this.#anchor, ++round);
    const to = route.shift()!;
    const moving: number[] = [];
    let distance = 0;
    this.#windows.forEach((window, i) => {
      const dx = to[i]!.x - from[i]!.x;
      const dy = to[i]!.y - from[i]!.y;
      if (dx || dy) {
        moving.push(i);
        distance = Math.max(distance, Math.hypot(dx, dy));
        this.#pose(window, dx < 0 ? 'left' : 'right');
      } else this.#pose(window, 'home');
    });
    const duration = Math.min(16000, Math.max(2800, distance * 7));
    const start = performance.now();
    const last = from.slice();
    const tick = () => {
      const fraction = Math.min(1, (performance.now() - start) / duration);
      for (const i of moving) {
        const point = roamPosition(from[i]!, to[i]!, fraction);
        if (last[i]!.x !== point.x || last[i]!.y !== point.y) this.#windows[i]!.setPosition(point.x, point.y);
        last[i] = point;
      }
      if (fraction === 1) for (const window of this.#windows) this.#pose(window, returning ? 'home' : 'visit');
      this.#timer = fraction === 1 ? setTimeout(() => this.#walk(to, route, round), GREETING_MS) : setTimeout(tick, FRAME_MS);
    };
    this.#timer = setTimeout(tick, FRAME_MS);
  }
}
