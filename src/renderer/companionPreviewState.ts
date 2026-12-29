import type { BrowserPreview } from '../shared/browserPreview.ts';
import { decodeWebpKeyframe, muxWebm, vp8Size, type VideoFrameData } from '../shared/browserWebm.ts';

export interface PreviewTile {
  preview: BrowserPreview;
  frames: VideoFrameData[];
  video?: Blob;
}

/** The relay sends the final frame again as the replay signal. A newly opened panel may only get that signal. */
export function previewTile(previous: PreviewTile | undefined, preview: BrowserPreview, now: number): PreviewTile {
  if (previous?.video && preview.replay) return previous;
  const frames = previous && !previous.video ? previous.frames : [];
  const last = frames.at(-1);
  const same = last && previous?.preview.webp === preview.webp;
  if (!preview.replay || !same) {
    const data = same ? last.data : decodeWebpKeyframe(preview.webp)!;
    if (last && !same) {
      const size = vp8Size(data)!;
      const prior = vp8Size(last.data)!;
      if (prior.width !== size.width || prior.height !== size.height) frames.length = 0;
    }
    if (last?.time === now) frames.pop();
    // At six frames per second, two seconds plus the final frame.
    while (frames.length >= 13 || (frames.length && frames[0]!.time < now - 2000)) frames.shift();
    frames.push({ time: now, data });
  }
  if (!preview.replay) return { preview, frames };
  const start = frames[0]!.time;
  const span = frames.at(-1)!.time - start;
  const scale = span > 0 && span < 800 ? 800 / span : 1;
  for (const frame of frames) frame.time = Math.round((frame.time - start) * scale);
  const bytes = muxWebm(frames, Math.max(1000, frames.at(-1)!.time + 160));
  return { preview, frames: [], video: new Blob([bytes], { type: 'video/webm' }) };
}
