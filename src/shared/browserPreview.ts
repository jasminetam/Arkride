export const BROWSER_PREVIEW_MAX_LENGTH = 256 * 1024;

export interface BrowserPreview {
  tabId: number;
  label: string;
  webp: string;
  replay?: boolean;
  /** Local monotonic arrival time, assigned by the desktop for panel playback only. */
  capturedAt?: number;
}
