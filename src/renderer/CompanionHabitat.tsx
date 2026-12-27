import { useState } from 'react';
import type { Crew } from './CompanionCrew.tsx';
import { decorate, furniture, habitat, unlocked, unlockHint, type Furniture, type Room } from './companionCrew.ts';
import './companionHabitat.css';

const illustrations = {
  'Oak stool': (
    <>
      <path fill="#bf7648" d="M11 23h6l-3 20H8zm20 0h6l3 20h-6zM15 33h18v4H15z" />
      <path fill="#db9259" d="M5 18h38v5c0 9-38 9-38 0z" />
      <ellipse cx="24" cy="18" rx="19" ry="7" fill="#ffcb86" />
      <path stroke="#ba7745" fill="none" d="M12 17q8-4 17-2m6 4q-6 3-14 2m-3-3h6" />
    </>
  ),
  'Reading chair': (
    <>
      <path fill="#e99a64" d="M9 34h6v10H9zm24 0h6v10h-6z" />
      <rect x="8" y="5" width="32" height="29" rx="9" fill="#ed7671" />
      <path fill="#ae4851" d="M4 24a5 5 0 0 1 10 0v6h20v-6a5 5 0 0 1 10 0v10q0 5-5 5H9q-5 0-5-5z" />
      <rect x="13" y="26" width="22" height="8" rx="4" fill="#ff9b82" />
      <path fill="#ffdc8f" d="m16 15 13-3 3 11-13 3z" />
    </>
  ),
  'Tiny desk': (
    <>
      <path fill="#b97555" d="M6 25h5v18H6zm31 0h5v18h-5zM23 27h14v9H23z" />
      <path stroke="#ffe1ac" d="M28 31h4" />
      <path fill="#edb774" d="M3 22h42v6H3z" />
      <path fill="#a7d5ee" d="M7 17h14v5H7z" />
      <path fill="#fff1bb" d="m9 16-2-4 12-3 2 5z" />
      <path fill="none" stroke="#ffc06d" strokeWidth="3" d="M29 20h12m-6 0 4-11-8-3" />
      <path fill="#ff9675" d="M24 10q7-12 10-1l1 4z" />
    </>
  ),
  Bookshelf: (
    <>
      <rect x="6" y="5" width="36" height="39" rx="2" fill="#c28055" />
      <path fill="#563841" d="M10 10h28v12H10zm0 16h28v13H10z" />
      <path fill="#6dd1bd" d="M12 10h6v12h-6zm16 17h7v12h-7z" />
      <path fill="#ffda79" d="M18 12h6v10h-6zm-6 22h14v5H12z" />
      <path fill="#ff8078" d="m25 12 6-2 4 10-6 2zM13 29h12v5H13z" />
      <path stroke="#ffcb86" strokeWidth="3" d="M5 5h38" />
    </>
  ),
  'Fern pot': (
    <>
      <path fill="#38ae88" d="M23 29Q5 29 3 12q16-1 20 17m2 0q2-17 20-20-1 17-20 20" />
      <path fill="#9ae385" d="M24 28Q11 16 24 3q12 12 0 25M22 29Q7 34 4 22q11-5 18 7m4 0q9-13 18-8-5 13-18 8" />
      <path stroke="#328766" d="M24 28V13" />
      <path fill="#ed8960" d="M12 29h24l-4 15H16z" />
      <rect x="10" y="27" width="28" height="6" rx="2" fill="#ffb177" />
      <path stroke="#ffdb9f" fill="none" d="m19 36 5 4 5-4" />
    </>
  ),
  'Lava lamp': (
    <>
      <path fill="#783f92" stroke="#ffd4fa" d="M18 9h12l5 20-4 7H17l-4-7z" />
      <path fill="#ff776b" stroke="none" d="M17 32q-3-7 3-7c7 0 1-8 8-7q4 1 2 6-4 3 1 8z" />
      <circle fill="#ffdc79" stroke="none" cx="22" cy="15" r="3" />
      <path fill="#aaa1d2" d="M18 9l2-6h8l2 6zm-1 26h14l4 9H13z" />
    </>
  ),
  'Fish tank': (
    <>
      <rect x="3" y="9" width="42" height="33" rx="4" fill="#5bbddd" />
      <path fill="#2876a2" stroke="none" d="M5 16q8 4 19 0t19 0v22H5z" />
      <path fill="#ff9e53" d="M17 25q8-12 19 0-9 11-19 0l-7 5V20z" />
      <circle cx="29" cy="24" r="1" />
      <path fill="none" stroke="#baf6ff" d="M36 21h1m-5-5h1" />
      <path fill="#8fe294" d="M9 38q-4-15 5-3 7-12 4 3z" />
      <path fill="#dfaf7b" d="M3 37h42v6H3zM3 7h42v5H3z" />
    </>
  ),
  'Moon lamp': (
    <>
      <path stroke="#e1ac79" strokeWidth="4" d="M24 32v9" />
      <path fill="#ffc08c" d="M11 44q1-6 13-6t13 6z" />
      <path fill="#ffe788" d="M25 4A16 16 0 1 0 40 25Q19 28 25 4Z" />
      <path stroke="#fff4b0" fill="#fff4b0" d="m35 6 2 6 5 2-5 2-2 5-2-5-5-2 5-2z" />
    </>
  ),
  'Star print': (
    <>
      <path stroke="#e6b883" fill="none" d="M12 14 24 4l12 10" />
      <rect x="4" y="11" width="40" height="32" rx="2" fill="#f2b77d" />
      <path fill="#504888" d="M9 16h30v22H9z" />
      <path fill="#ffe68e" stroke="none" d="m24 18 3 6 7 1-5 4 1 6-6-3-6 3 1-6-5-4 7-1z" />
      <path stroke="#fff" d="M13 20h1m19 1h1m-21 12h1" />
    </>
  ),
  'Cuckoo clock': (
    <>
      <path stroke="#efba71" d="M24 30v10m-8-9v6m16-6v6" />
      <circle cx="24" cy="41" r="4" fill="#ffda74" />
      <path fill="#d8884c" d="M10 14 24 5l14 9v19H10z" />
      <path fill="#ef7469" d="M4 16 24 2l20 14-4 4L24 9 8 20z" />
      <circle cx="24" cy="23" r="9" fill="#fff2c6" />
      <path fill="none" d="M24 17v6l4 2" />
    </>
  ),
  'Braided rug': (
    <>
      <ellipse cx="24" cy="24" rx="22" ry="12" fill="#b84e53" />
      <ellipse cx="24" cy="24" rx="18" ry="9" fill="#f7ac68" stroke="#ffe09e" strokeDasharray="2 3" />
      <path fill="#cb5954" d="m11 24 13-6 13 6-13 6z" />
      <path fill="#ffde9a" stroke="none" d="m18 24 6-3 6 3-6 3z" />
    </>
  ),
  'Cloud rug': (
    <>
      <path fill="#9cbaee" d="M11 35Q-5 33 7 22q1-8 10-7 11-11 17 2 10-1 10 8 5 9-9 10-12 8-24 0Z" />
      <path fill="#e3f8ff" stroke="none" d="M10 31q-8-4 1-8 1-6 8-4 8-9 13 2 9-1 8 6t-8 4q-9 7-22 0" />
    </>
  ),
};

export function FurnitureArt({ item }: { item: Furniture }) {
  return (
    <g stroke="#352237" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
      {illustrations[item]}
    </g>
  );
}

export function HabitatArt({ room }: { room: Room }) {
  return (
    <g aria-hidden="true" pointerEvents="none">
      {room.floor && (
        <g transform="translate(68 119) scale(2.58 .8)">
          <FurnitureArt item={room.floor} />
        </g>
      )}
      {room.wall && (
        <g transform="translate(12 20)">
          <FurnitureArt item={room.wall} />
        </g>
      )}
      {room.left && (
        <g transform="translate(1 95)">
          <FurnitureArt item={room.left} />
        </g>
      )}
      {room.right && (
        <g transform="translate(211 95)">
          <FurnitureArt item={room.right} />
        </g>
      )}
    </g>
  );
}

const sides = furniture.slice(0, 8);
const choices = { left: sides, right: sides, wall: furniture.slice(8, 10), floor: furniture.slice(10) };
const slots = ['left', 'right', 'wall', 'floor'] as const;

export function HabitatEditor({ crew }: { crew: Crew }) {
  const project = crew.project ?? '';
  const room = crew.rooms[project] ?? {};
  const [slot, setSlot] = useState<keyof Room>('left');
  const [selection, select] = useState<Furniture>();
  const placed = room[slot];
  const item = selection ?? placed ?? choices[slot][0]!;
  const opposite = slot === 'left' ? 'right' : 'left';
  const moving = room[opposite] === item;
  const earned = furniture.reduce((count, piece) => count + Number(unlocked(crew, piece)), 0);
  const action = placed === item ? 'Clear' : moving ? (placed ? 'Swap' : 'Move') : 'Place';
  function apply() {
    let rooms = decorate(crew, project, slot, placed === item ? null : item);
    if (moving && placed) rooms = decorate({ ...crew, rooms }, project, opposite, placed);
    crew.change({ rooms });
  }
  return (
    <>
      <div className="habitat-summary">
        <span className="ellipsis">{project ? habitat(project).label : 'Personal home'}</span>
        <span>
          {earned} earned · {furniture.length - earned} locked
        </span>
      </div>
      <div className="wardrobe-slots habitat-slots" role="group" aria-label="Room slot">
        {slots.map(name => (
          <button
            type="button"
            key={name}
            aria-pressed={name === slot}
            onClick={() => {
              setSlot(name);
              select(undefined);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="habitat-preview">
        <svg viewBox="0 0 260 150" role="img" aria-label={slots.map(name => `${name}: ${room[name] ?? 'empty'}`).join(', ')}>
          <path fill="#48312c" d="M0 112h260v38H0z" />
          <path stroke="#8b5f45" strokeWidth="3" d="M0 112h260m-230 0-17 38m217-38 17 38M0 131h260" />
          <HabitatArt room={room} />
          <rect x="102" y="79" width="56" height="57" rx="21" fill="#241c22" stroke="var(--accent)" strokeWidth="5" />
          <path d="M120 100v7m20-7v7m-15 9q5 5 10 0m-5-37V69" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" fill="none" />
          <circle cx="130" cy="65" r="6" fill="var(--accent)" />
        </svg>
        <div aria-live="polite">
          <strong>{item}</strong>
          {unlocked(crew, item) ? (
            <button className="wardrobe-action" type="button" onClick={apply}>
              {action} · {slot}
            </button>
          ) : (
            <div className="faint">Locked · {unlockHint(crew, item)}</div>
          )}
        </div>
      </div>
      <div className="wardrobe-grid habitat-grid" role="group" aria-label="Furniture">
        {choices[slot].map(choice => {
          const available = unlocked(crew, choice);
          const label = available ? (placed === choice ? `${choice} · Placed` : choice) : `${choice} · Locked · ${unlockHint(crew, choice)}`;
          return (
            <button key={choice} type="button" title={label} aria-label={label} aria-pressed={choice === item} onClick={() => select(choice)}>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <FurnitureArt item={choice} />
              </svg>
              {placed === choice ? (
                <span aria-hidden="true">✓</span>
              ) : (
                !available && (
                  <svg className="wardrobe-lock" width="11" height="12" viewBox="0 0 11 12" aria-hidden="true">
                    <rect x="1" y="5" width="9" height="7" rx="2" fill="currentColor" />
                    <path d="M3 6V4a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                )
              )}
            </button>
          );
        })}
      </div>
    </>
  );
}
