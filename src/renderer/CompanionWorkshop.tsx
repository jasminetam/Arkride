import { useEffect, useLayoutEffect, useState } from 'react';
import type { CompanionState } from '../shared/companion.ts';
import type { Crew } from './CompanionCrew.tsx';
import { planWorkshop, workshopScene, type Scene } from './companionWorkshop.ts';
import './companionWorkshop.css';

const colours = ['var(--accent)', 'var(--ok)', 'var(--warn)', '#b59afc', '#82c6ff'];

function Helper({ x, y = 23, pet = 0, motion, soot }: { x: number; y?: number; pet?: number; motion?: string; soot?: boolean }) {
  return (
    <g transform={`translate(${x} ${y})`} stroke={colours[pet]}>
      <g className={motion}>
        <path d="M-4 8v2m8-2v2M0-8v-3" />
        <circle cy="-11" r="1.2" fill={colours[pet]} />
        <rect x="-9" y="-8" width="18" height="16" rx="7" fill={soot ? '#514b48' : '#211b18'} />
        <path d="M-3-2v3m6-3v3" strokeWidth="2.3" />
        {soot && <path d="M-7-4l3-2m6 10l4-1M0-6l3 1" stroke="#201a17" strokeWidth="3" />}
      </g>
    </g>
  );
}

function Note({ x, y, motion }: { x: number; y: number; motion?: string }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className={motion}>
        <rect width="17" height="12" rx="1.5" fill="#ffdfaf" />
        <path d="M1 2l7.5 5L16 2" stroke="#8e5031" fill="none" />
      </g>
    </g>
  );
}

function Machine() {
  return (
    <g>
      <rect x="23" y="18" width="22" height="16" rx="3" fill="#243238" stroke="#82c6ff" />
      <path d="M39 23h2m-2 5h2" stroke="var(--ok)" />
      <g className="ws-gear" stroke="#82c6ff">
        <path d="M30 20v12m-6-6h12m-10-4 8 8m0-8-8 8" strokeWidth="2.4" />
        <circle cx="30" cy="26" r="4" />
      </g>
    </g>
  );
}

function Lens() {
  return (
    <g className="ws-scan" stroke="var(--ok)">
      <circle cx="37" cy="18" r="8" fill="#87e5e640" />
      <path d="M43 24l8 8" strokeWidth="4" />
      <path d="M32 17q0-3 4-4" stroke="#fffbeb" />
    </g>
  );
}

function Props({ scene, team }: { scene: Scene; team: boolean }) {
  switch (scene) {
    case 'photo':
    case 'wave':
      return (
        <g>
          {scene === 'photo' && <rect className="ws-flash" x="3" y="2" width="62" height="40" rx="3" stroke="#ffdfaf" strokeWidth="3" />}
          {[3, 2, 0, 1, 4].map((pet, i) => (
            <Helper key={pet} x={10 + i * 12} y={i % 2 ? 16 : 26} pet={pet} motion={scene === 'wave' ? 'ws-wave' : undefined} />
          ))}
          <path d="M27 37h14" stroke="#ffdfaf" />
        </g>
      );
    case 'request':
      return (
        <>
          <Helper x={15} />
          <Note x={31} y={18} motion="ws-arrive" />
        </>
      );
    case 'delegation':
      return (
        <>
          <Helper x={11} />
          <Helper x={55} y={13} pet={1} />
          <Helper x={55} y={32} pet={2} />
          <Note x={25} y={7} motion="ws-send" />
          <Note x={25} y={25} motion="ws-send ws-later" />
        </>
      );
    case 'build':
      return (
        <>
          <Helper x={12} />
          {team && <Helper x={56} pet={4} />}
          <Machine />
          <path className="ws-strike" d="M18 25l10-14m-4-3 8 6" strokeWidth="3" />
          {team && <path className="ws-fit" d="M49 25l-5-12-5 2 5 12z" stroke="#82c6ff" />}
        </>
      );
    case 'last':
      return (
        <>
          <Helper x={12} y={26} />
          <Helper x={29} y={26} pet={1} />
          <Helper x={55} y={18} pet={4} motion="ws-hop" />
          <path d="M19 11l7 2m3-7 5 4M43 32h22l-2-6H45z" />
          <path className="ws-type" d="M49 27v-4m8 4v-4" stroke="#82c6ff" strokeWidth="3" />
        </>
      );
    case 'watch':
      return (
        <>
          <Helper x={14} />
          <Helper x={54} pet={2} motion="ws-hop" />
          <path d="M30 14V9m0 21v5" strokeWidth="6" />
          <circle cx="30" cy="22" r="8" />
          <path className="ws-tick" d="M30 17v5l4 1" stroke="#ffdfaf" />
        </>
      );
    case 'handoff':
      return (
        <>
          <Helper x={15} />
          <Helper x={53} pet={1} />
          <Note x={25} y={25} motion="ws-arrive" />
          <g className="ws-five">
            <path d="M22 23l11-10" strokeWidth="4" />
            <path d="M46 23l-11-10" stroke="var(--ok)" strokeWidth="4" />
          </g>
          <path className="ws-pop" d="M34 8V3m-5 7-4-4m14 4 4-4" />
        </>
      );
    case 'conflict':
      return (
        <g className="ws-tug">
          <Helper x={13} pet={2} />
          <Helper x={55} pet={1} />
          <path d="M20 17l9 2 5-3 6 3 8-2v14l-8 2-6-3-5 3-9-2z" fill="#ffdfaf" />
          <path d="M34 17l-3 5 6 2-3 5" stroke="#8e5031" />
        </g>
      );
    case 'inspect':
      return (
        <>
          <Helper x={12} pet={1} />
          <Machine />
          <Lens />
        </>
      );
    case 'commit':
    case 'release':
    case 'deliver':
    case 'package':
      return (
        <>
          <Helper x={12} />
          <g className={scene === 'package' ? 'ws-pack' : 'ws-ship'}>
            <path d="M26 15h22v18H26z" fill="#ae693e" />
            <path className="ws-tape" d="M34 15h6v8l-3-2-3 2z" fill="#ffdfaf" stroke="none" />
            <path d="M30 29h6" stroke="#ffdfaf" />
          </g>
        </>
      );
    case 'files':
    case 'approval':
      return (
        <>
          <Helper x={15} />
          <rect x="25" y="10" width="22" height="24" rx="2" />
          <g className={scene === 'files' ? 'ws-flip' : undefined}>
            <rect x="29" y="7" width="22" height="24" rx="2" fill="#ffdfaf" />
            <path d="M34 14h12m-12 5h8m-8 5h5" stroke="#8e5031" />
          </g>
          {scene === 'approval' && <path d="M36 5h8v4h-8zM47 27l10-12" strokeWidth="3" />}
        </>
      );
    case 'detective':
      return (
        <>
          <Helper x={20} y={25} />
          <path d="M6 17h29l-6-4q-9-15-18 0z" fill="#835634" />
          <Lens />
        </>
      );
    case 'typing':
      return (
        <>
          <Helper x={22} y={19} />
          <path d="M12 33h31l-2-6H14zM44 32l6-18h10l-6 18z" />
          <path className="ws-type" d="M19 26v-3m11 4v-3" strokeWidth="4" />
          <path className="ws-flip" d="M36 10h7m-6 5h4" stroke="var(--ok)" />
        </>
      );
    case 'test':
    case 'fail':
      return (
        <>
          <Helper x={17} pet={4} soot={scene === 'fail'} />
          <path d="M37 13h10m-8 0v8l-7 12h20l-7-12v-8" stroke="#82c6ff" />
          <path d="M39 25h6l3 5H36z" fill="var(--ok)" stroke="none" />
          {scene === 'test' ? (
            <g className="ws-steam" stroke="var(--ok)">
              <circle cx="41" cy="9" r="2" />
              <circle cx="49" cy="6" r="1" />
            </g>
          ) : (
            <path className="ws-boom" d="M31 26l-8-12 11 2-2-12 9 8 9-8-1 11 14-4-8 12 6 6-17-1z" fill="#514b48" stroke="var(--bad)" />
          )}
        </>
      );
    case 'pass':
    case 'recovery':
      return (
        <>
          <Helper x={14} pet={1} />
          <g className="ws-stamp">
            <circle cx="39" cy="22" r="12" stroke="var(--ok)" strokeWidth="3" />
            <path d="M33 22l5 5 8-10" stroke="var(--ok)" strokeWidth="3" />
          </g>
        </>
      );
    case 'bug':
      return (
        <g className="ws-chase">
          <Helper x={15} />
          <path d="M21 25l12-11 11 8 3-16-14 8" stroke="#ffdfaf" />
          <path d="M47 24l10 8m0-8-10 8m5-12v5" stroke="var(--bad)" />
          <ellipse cx="52" cy="28" rx="4" ry="5" fill="var(--bad)" />
        </g>
      );
    case 'compact':
      return (
        <>
          <Helper x={12} />
          <g className="ws-pack">
            <path d="M29 26l-3-13 10 1 3-8 6 8 8-2-5 15z" fill="#ffdfaf" />
            <path d="M35 13V8h8v5m-19 4h31" strokeWidth="3" />
          </g>
          <rect x="24" y="22" width="31" height="12" rx="2" fill="#8e5031" />
          <path d="M31 22v12m17-12v12" />
        </>
      );
    case 'limit':
      return (
        <>
          <Helper x={15} />
          <g className="ws-glass">
            <path d="M33 10h20L34 33h18zM31 10h24M31 33h24" />
            <path d="M39 14h8l-4 5zM37 31l6-5 6 5z" fill="#ffdfaf" stroke="none" />
          </g>
        </>
      );
    case 'long':
      return (
        <>
          <Helper x={16} />
          <path d="M45 20h6q9 6-2 9h-4M29 18h19v11l-4 5H33l-4-5z" fill="#8e5031" />
          <path className="ws-steam" d="M34 15q-5-4 0-8m9 8q-5-4 0-8" stroke="#ffdfaf" />
        </>
      );
  }
}

export function Workshop({ state, crew, onScene }: { state: CompanionState; crew: Crew; onScene?: (active: boolean) => void }) {
  const [plan, setPlan] = useState(() => planWorkshop(undefined, state, crew.groupUnlocked, Date.now()));
  const until = plan.cues[0]?.until;
  useEffect(() => {
    if (plan.state !== state) {
      setPlan(planWorkshop(plan, state, crew.groupUnlocked, Date.now()));
      return;
    }
    if (!until) return;
    const timer = window.setTimeout(() => setPlan(planWorkshop(plan, state, crew.groupUnlocked, Date.now())), until - Date.now());
    return () => window.clearTimeout(timer);
  }, [state, plan, until, crew.groupUnlocked]);
  const scene = workshopScene(plan);
  const active = !!scene;
  useLayoutEffect(() => {
    if (!active || !onScene) return;
    onScene(true);
    return () => onScene(false);
  }, [active, onScene]);
  if (!scene) return null;
  return (
    <g className="workshop" data-workshop={scene} transform="translate(6 5)" aria-hidden="true">
      <g className="ws-table" key={scene}>
        <path d="M9 37h50m-46 1v4m42-4v4" strokeWidth="3" />
        <Props scene={scene} team={state.workers > 0} />
      </g>
    </g>
  );
}
