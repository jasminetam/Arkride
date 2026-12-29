import { memo, useLayoutEffect, useRef, useState } from 'react';
import { previewGrid } from '../shared/companion.ts';
import { previewTile, type PreviewTile } from './companionPreviewState.ts';
import './companionPreviews.css';

interface NumberedTab {
  number: number;
  tile: PreviewTile;
}

const TabPreview = memo(function TabPreview({ number, tile }: NumberedTab) {
  const { preview, video } = tile;
  const player = useRef<HTMLVideoElement>(null);
  useLayoutEffect(() => {
    if (!video) return;
    const url = URL.createObjectURL(video);
    player.current!.src = url;
    return () => URL.revokeObjectURL(url);
  }, [video]);
  return (
    <article>
      <header>
        <strong>Tab {number}</strong>
        <span className="ellipsis">{preview.label}</span>
        <small>{video ? 'Replay' : 'Live'}</small>
      </header>
      {video ? <video ref={player} autoPlay muted playsInline disablePictureInPicture /> : <img src={`data:image/webp;base64,${preview.webp}`} alt="" />}
    </article>
  );
});

export function CompanionPreviews() {
  const [tiles, setTiles] = useState<NumberedTab[]>([]);
  const [viewport, setViewport] = useState(() => ({ width: innerWidth, height: innerHeight }));
  useLayoutEffect(() => {
    const tabs = new Map<number, NumberedTab>();
    // Public IDs can run to 16 digits. Keep short numbers stable across actions for this panel's lifetime.
    const numbers = new Map<number, number>();
    const resize = () => setViewport({ width: innerWidth, height: innerHeight });
    window.addEventListener('resize', resize);
    window.companion?.onPreview((tabId, preview) => {
      if (preview) {
        if (!numbers.has(tabId)) numbers.set(tabId, numbers.size + 1);
        const tile = previewTile(tabs.get(tabId)?.tile, preview, Math.round(preview.capturedAt ?? performance.now()));
        tabs.set(tabId, { number: numbers.get(tabId)!, tile });
      } else tabs.delete(tabId);
      setTiles([...tabs.values()]);
    });
    window.companion?.ready();
    return () => window.removeEventListener('resize', resize);
  }, []);
  if (!tiles.length) return null;
  const { columns, scale } = previewGrid(viewport.width, viewport.height, tiles.length);
  return (
    <div className="companion-previews" style={{ gridTemplateColumns: `repeat(${columns}, 240px)`, transform: `scale(${scale})` }}>
      {tiles.map(tab => (
        <TabPreview key={tab.number} {...tab} />
      ))}
    </div>
  );
}
