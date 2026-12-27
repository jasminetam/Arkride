import { useEffect, useRef, useState } from 'react';
import type { CompanionState } from '../shared/companion.ts';
import type { Crew } from './CompanionCrew.tsx';
import { lifeScene, type LifeScene } from './companionLifeScene.ts';
import './companionLife.css';

type Props = { state: CompanionState; crew: Crew; dragging: boolean; variant: string; turn: number };

export function PetLife({ state, crew, dragging, variant, turn }: Props) {
  const [startled, setStartled] = useState(dragging);
  useEffect(() => {
    if (dragging) {
      setStartled(true);
    } else if (startled) {
      const timer = window.setTimeout(() => setStartled(false), 1300);
      return () => clearTimeout(timer);
    }
  }, [dragging, startled]);
  if (dragging || startled)
    return (
      <g className="pet-life" data-life={dragging ? 'startle' : 'recover'}>
        <path stroke="#ffd47a" strokeWidth="4" d="M178 55l6-14m3 21 14-7m-12 17 11 3" />
      </g>
    );
  if (state.mood === 'running' && state.activity === 'writing' && new Date().getHours() === 0) {
    return (
      <g className="pet-life" transform="translate(-47 31) scale(.78)">
        <PropsArt scene="snack" />
      </g>
    );
  }
  if (state.mood !== 'idle') return null;
  return <Pastime crew={crew} variant={variant} turn={turn} />;
}

function Pastime({ crew, variant, turn }: Pick<Props, 'crew' | 'variant' | 'turn'>) {
  const [seed] = useState(() => Math.floor(Math.random() * 4096));
  const scene = lifeScene(variant, turn, seed, new Date(), crew.adoptedAt, crew.rain);
  const art = useRef<SVGGElement>(null);
  const chase = variant === 'blink' || variant === 'breathe';
  useEffect(() => {
    if (!chase || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const stage = art.current!.ownerSVGElement!;
    let frame = 0;
    let x = 0;
    let y = 0;
    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      stage.style.removeProperty('--life-x');
      stage.style.removeProperty('--life-y');
    }
    function move(event: MouseEvent) {
      x = event.clientX;
      y = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const box = stage.getBoundingClientRect();
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) return reset();
        stage.style.setProperty('--life-x', `${((x - box.left) / box.width) * 14 - 7}px`);
        stage.style.setProperty('--life-y', `${((y - box.top) / box.height) * 8 - 4}px`);
      });
    }
    document.addEventListener('mousemove', move);
    document.documentElement.addEventListener('mouseleave', reset);
    return () => {
      document.removeEventListener('mousemove', move);
      document.documentElement.removeEventListener('mouseleave', reset);
      reset();
    };
  }, [chase]);
  if (!scene) return null;
  return (
    <g ref={art} className="pet-life" data-life={scene}>
      <PropsArt scene={scene} />
    </g>
  );
}

function Friend({ x, sleepy = false, gold = false }: { x: number; sleepy?: boolean; gold?: boolean }) {
  return (
    <g transform={`translate(${x} 111)`} stroke={gold ? '#ffcf6c' : '#83dec2'}>
      <path d="M0-13v-11" />
      <circle cy="-24" r="3" fill="#fff2c4" />
      <rect x="-19" y="-16" width="38" height="37" rx={gold ? 10 : 17} fill="#1f2128" />
      <rect x="-14" y="-10" width="28" height="18" rx="8" fill="#07090d" />
      <path d={sleepy ? 'M-9-1q3 4 6 0M3-1q3 4 6 0' : 'M-6-3v4M6-3v4'} strokeWidth="3" />
    </g>
  );
}

function Gift({ gold = false }: { gold?: boolean }) {
  return (
    <g className={gold ? 'life-give' : 'life-return'}>
      <rect x="-11" y="-9" width="22" height="18" rx="3" fill={gold ? '#ffcc68' : '#e86464'} />
      <path d="M0 9V-9c-14-9-2-13 0 0 2-13 14-9 0 0M-11-4h22" stroke="#fff4d9" />
    </g>
  );
}

function PropsArt({ scene }: { scene: LifeScene }) {
  switch (scene) {
    case 'fish':
      return (
        <>
          <path d="M70 139h111v7H70z" fill="#5e4c45" />
          <path d="M172 106Q195 44 222 60" stroke="#ffc577" strokeWidth="4" />
          <g className="life-line">
            <path d="M222 60v65" stroke="#fff0c6" strokeWidth="1.5" />
            <path d="M222 122q-17 8 0 19l-6 6h12l-6-6q17-11 0-19z" fill="#70d6c5" />
            <circle cx="220" cy="129" r="1.5" fill="#201c21" />
          </g>
          <path d="M199 143q6-5 13 0m21 0q6-5 13 0" stroke="#91d8ff" />
        </>
      );
    case 'edge':
    case 'perch':
      return (
        <>
          <path d="M32 149v-4q0-7 7-7h182q7 0 7 7v4" fill="#423939" />
          <path d="M43 144h2m6 0h2m6 0h2" stroke="#ffe3af" strokeWidth="3" />
          {scene === 'edge' && (
            <g className="life-peek">
              <Friend x={24} />
            </g>
          )}
        </>
      );
    case 'fort':
      return (
        <>
          <path d="M44 140 130 26l86 114M130 26l-16-10 16-7z" stroke="#f7d9a7" fill="none" strokeWidth="4" />
          {[0, 1].map(i => (
            <g key={i} transform={i ? 'translate(260) scale(-1 1)' : undefined}>
              <rect x="32" y="120" width="64" height="23" rx="11" fill="#a795df" />
              <g className="life-stack">
                <rect x="45" y="96" width="43" height="24" rx="11" fill="#ffc991" />
                <path d="M54 108h24" stroke="#f39476" strokeDasharray="2 5" />
              </g>
            </g>
          ))}
        </>
      );
    case 'cards':
      return (
        <>
          <Friend x={46} />
          <Friend x={214} gold />
          <rect x="25" y="126" width="210" height="18" rx="9" fill="#28534d" />
          {[53, 120, 134, 207].map((x, i) => (
            <g key={x} transform={`translate(${x} 129) rotate(${i % 2 ? -12 : 12})`}>
              <g className={i === 1 ? 'life-deal' : undefined}>
                <rect x="-9" y="-13" width="18" height="26" rx="3" fill="#fff4de" />
                <path d="M0-6 4 0 0 6-4 0z" fill={i % 2 ? '#de5564' : '#27253f'} stroke="none" />
              </g>
            </g>
          ))}
        </>
      );
    case 'blanket':
      return (
        <>
          <Friend x={68} sleepy />
          <Friend x={192} gold sleepy />
          <path d="M39 143q-2-32 29-25t62-2q21-4 48 2t39-1l5 26z" fill="#7262a0" />
          <path d="M49 137h161M65 123v18m30-18v18m32-18v18m31-18v18m33-15v15" stroke="#e0ccff" strokeDasharray="3 5" />
        </>
      );
    case 'laptop':
    case 'recursive':
      return (
        <>
          <rect x="97" y="109" width="66" height="31" rx="4" fill="#262534" />
          <path d="M90 141h80" strokeWidth="5" />
          {scene === 'recursive' ? (
            <g className="life-boot">
              <text x="101" y="121" fill="#fff" stroke="none" fontSize="9">
                Arkride
              </text>
              <path d="M103 127h24m-24 5h15" stroke="#8ed9be" />
              <g transform="translate(137 88) scale(.33)">
                <Friend x={33} />
              </g>
            </g>
          ) : (
            <>
              <path d="m108 118 6 5-6 5" stroke="#ffc979" />
              <path className="life-code" d="M120 120h30m-30 7h19m5 0h6" stroke="#8ed9be" />
            </>
          )}
        </>
      );
    case 'gifts':
      return (
        <>
          <Friend x={45} />
          <Friend x={215} gold />
          <Gift />
          <Gift gold />
        </>
      );
    case 'ghosts':
      return (
        <>
          {[42, 218].map(x => (
            <g key={x} transform={`translate(${x} 110)`}>
              <g className="life-ghost">
                <path d="M-22 24V0a22 22 0 0 1 44 0v24l-11-7-11 7-11-7z" fill="#efeaff" />
                <path d="M-7-4v6M7-4v6" strokeWidth="5" />
              </g>
            </g>
          ))}
        </>
      );
    case 'rain':
      return (
        <>
          <path d="M106 108l-12 24q36 9 72 0l-12-24-24 6z" fill="#f7be49" />
          <path d="M130 114v20M182 18v91q0 10-10 3" stroke="#ffe7a6" strokeWidth="3" />
          <path d="M102 45q53-74 126 0-17-9-31 0-16-9-32 0-16-9-32 0-16-9-31 0z" fill="#6fc8d6" />
          <path d="M133 44q12-32 27-36 24 6 37 36" />
          <path className="life-drops" d="M80 56l-4 10m142-6-4 10m23 18-4 10m-178-5-4 10" stroke="#a7e5ff" strokeWidth="3" />
        </>
      );
    case 'snack':
      return (
        <>
          <circle cx="110" cy="125" r="17" fill="#f1b467" />
          <path d="M102 122h1m9-7h1m3 14h1m-12 4h1" strokeWidth="4" />
          <path d="M142 113h22v24h-22zM164 118q17 6 0 13" fill="#c4ebf3" />
          <path className="life-ghost" d="M151 109q-6-6 1-10" stroke="#fff4db" />
        </>
      );
    case 'cake':
      return (
        <>
          <rect x="105" y="117" width="50" height="25" rx="4" fill="#f59392" />
          <path d="M105 125q6 8 12 0t12 0 12 0 14 0v-9h-50z" fill="#fff3da" />
          <path d="M130 116v-9" stroke="#88e0cd" strokeWidth="5" />
          <path className="life-flame" d="M130 95q-10 10 0 11 10-1 0-11" fill="#ffcf61" />
        </>
      );
  }
}
