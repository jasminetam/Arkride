import type { BrowserWindow } from 'electron';

/** Hiding a native full-screen window leaves a black Space on macOS. */
export async function captureBehindWindow<T>(window: BrowserWindow, mac: boolean, capture: () => Promise<T>): Promise<T> {
  const restoreFullScreen = mac && window.isFullScreen();
  if (restoreFullScreen) {
    const { promise, resolve } = Promise.withResolvers<void>();
    const done = () => resolve();
    window.once('leave-full-screen', done);
    window.once('closed', done);
    try {
      window.setFullScreen(false);
      await promise;
    } finally {
      window.off('leave-full-screen', done);
      window.off('closed', done);
    }
    if (window.isDestroyed()) throw new Error('The window closed before capture.');
  }
  window.hide();
  try {
    return await capture();
  } finally {
    if (!window.isDestroyed()) {
      window.show();
      window.focus();
      if (restoreFullScreen) window.setFullScreen(true);
    }
  }
}
