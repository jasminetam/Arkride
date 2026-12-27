import { useState, type CSSProperties } from 'react';
import { colors, Preview, type Crew } from './CompanionCrew.tsx';
import type { Pet } from './companionCrew.ts';
import './companionVillage.css';

// Clockwise around the green. Positions are shared by the hit targets and handoffs.
const neighbours = [
  { pet: 'orange', x: 37, y: 51 },
  { pet: 'mint', x: 115, y: 43 },
  { pet: 'gold', x: 193, y: 51 },
  { pet: 'blue', x: 165, y: 108 },
  { pet: 'purple', x: 65, y: 108 },
] as const;
const games = ['Picnic', 'Ball', 'Dance'] as const;
type Game = (typeof games)[number] | 'Hello';

function Cottage({ pet }: { pet: Pet }) {
  return (
    <g stroke="#302337" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill="currentColor">
      <ellipse cy="16" rx="23" ry="5" fill="#193e45" stroke="none" />
      <rect x="-16" y="-5" width="32" height="21" rx="4" fill="#ecc898" />
      <path fill="#684147" d="M-4 16V9a4 4 0 0 1 8 0v7z" />
      <path fill="#fff298" d="M-13 4h6v6h-6zm20 0h6v6H7z" />
      {pet === 'orange' && (
        <>
          <path fill="#b96d53" d="M8-14h6v10H8z" />
          <path d="M-20 0 0-16 20 0H9L0-6-9 0Z" />
          <path fill="#fff2af" d="m-4-6 4-4 4 4-4 4z" />
        </>
      )}
      {pet === 'mint' && (
        <>
          <path d="M0-10Q-17-13-21 1-9 5 0-5 9 5 21 1 17-13 0-10Z" />
          <path fill="#bdec7a" d="M0-9q-10 1-10-9Q0-18 0-9q0-10 11-10-1 9-11 10Z" />
        </>
      )}
      {pet === 'gold' && (
        <>
          <path d="M-20-3Q-19-17 0-17T20-3v3q-5 6-10 0Q5 6 0 0q-5 6-10 0-5 6-10 0Z" />
          <path fill="#895435" d="M-17-9h34l2 4h-38z" />
          <path fill="#ffefa7" d="m0-12 5 3v5L0-1l-5-3v-5z" />
        </>
      )}
      {pet === 'blue' && (
        <>
          <path d="M-19 1v-13l12 6v-6l12 6v-6l14 7v6Z" />
          <path fill="#f5be76" d="M10-8v-10h5v13Z" />
          <circle cy="-3" r="5" fill="#eee4ca" />
          <path fill="none" d="M0-6v3h3" />
        </>
      )}
      {pet === 'purple' && (
        <>
          <path d="M-20 1Q-11-6-9-14L0-21 9-14Q11-6 20 1Z" />
          <path fill="#ffe591" d="M1-15q-1 7 6 7A7 7 0 1 1 1-15Z" />
        </>
      )}
    </g>
  );
}

function Green() {
  return (
    <svg viewBox="0 0 230 136" aria-hidden="true">
      <path fill="#313755" d="M0 0h230v136H0z" />
      <path fill="#ffe290" d="M74 4q-2 9 8 8A7 7 0 1 1 74 4Z" />
      <path stroke="#fffbd3" strokeWidth="2" strokeLinecap="round" d="M13 8h.1M48 5h.1m10 9h.1M88 6h.1m52 1h.1m16 8h.1m12-10h.1m47 6h.1" />
      <path fill="#285058" d="M0 22Q41 11 73 31q39-31 84-4 34-20 73-8v117H0Z" />
      <path fill="#367466" d="M0 34Q59 46 92 30t78 5q30 10 60-4v105H0Z" />
      <path fill="#519472" d="M0 85q55-47 117-38t113 41v48H0Z" />
      <path stroke="#ceaa76" strokeWidth="15" strokeLinejoin="round" fill="none" d="M28 42Q37 89 98 84L115 38 132 84Q193 88 202 41M30 105q82-46 170 0M115 82v54" />
      <path stroke="#edca91" strokeWidth="3" strokeLinecap="round" strokeDasharray="5 8" fill="none" d="M31 51q5 27 47 32m38-30-9 22m44 8q43-5 48-34M39 100Q115 59 191 100m-76-5v40" />
      <path stroke="#253743" fill="none" d="M30 16q38 27 85-4 47 31 85 4" />
      <path stroke="#ffdf87" strokeWidth="4" strokeLinecap="round" strokeDasharray=".1 10" fill="none" d="M40 23q32 15 66-4m18 0q33 19 66 4" />
      {neighbours.map(({ pet, x, y }) => (
        <g key={pet} color={colors[pet]} transform={`translate(${y < 80 ? x : x < 115 ? 24 : 206} ${y < 80 ? y - 22 : 91})`}>
          <Cottage pet={pet} />
        </g>
      ))}
      {[
        [8, 53],
        [223, 64],
        [16, 119],
        [93, 124],
        [141, 121],
        [210, 121],
        [73, 47],
        [156, 45],
      ].map(([x, y]) => (
        <g key={x} transform={`translate(${x} ${y})`}>
          <path fill="#2e6754" d="M0 6q-8-1-7-6l6 3 3-9 1 8 4-4q0 8-7 8Z" />
          <circle cy="-2" r="2" fill="#ffdf81" />
          <circle cx="5" r="1.5" fill="#ffd4cc" />
        </g>
      ))}
    </svg>
  );
}

const parcels = {
  Hello: <path d="M0 6-6 0C-11-6-3-10 0-5 4-10 11-5 6 0Z" fill="#ff7a85" />,
  Ball: (
    <>
      <circle r="7" fill="#f9f2d6" />
      <path d="M-6-3Q0-1 5-5M-5 5Q0 1 6 3" fill="none" stroke="#df5653" strokeWidth="3" />
    </>
  ),
  Picnic: (
    <>
      <path fill="#f68667" d="M-7 2Q-6-6 5-7 9 6 0 7Z" />
      <path fill="#bbf48a" d="M-5 0q-7-3-3-7 3-3 6 4l3-3-1 7Z" />
      <path stroke="#fffac6" d="M1-2h1m1 4h1" />
    </>
  ),
  Dance: <path fill="#fff088" d="M-3 3V-6l10-2V3a4 3 0 1 1-3-3v-4l-4 1v8a4 3 0 1 1-3-2Z" />,
};

export function Village({ crew, visit }: { crew: Crew; visit: (pet: Pet) => void }) {
  const [leader, choose] = useState(() => neighbours.findIndex(({ pet }) => pet === crew.favourite));
  const [game, play] = useState<Game>('Hello');
  const selected = neighbours[leader]!.pet;
  const name = crew.names[selected];
  const beat = game === 'Hello' ? 2.4 : game === 'Picnic' ? 1.5 : game === 'Ball' ? 0.92 : 0.72;
  return (
    <>
      <div className="village" data-game={game} style={{ '--beat': `${beat}s` } as CSSProperties}>
        <Green />
        <svg viewBox="0 0 230 136" aria-hidden="true">
          {game === 'Picnic' && (
            <g transform="translate(115 87)">
              <path fill="#fff0d4" d="M-26-10h52l5 21h-62Z" />
              <path fill="none" stroke="#df5c59" strokeWidth="5" opacity=".7" d="M-26-6h52M-28 4h56M-20-10l-3 21m13-21-1 21M0-10v21m10-21 1 21m9-21 3 21" />
              <ellipse rx="16" ry="8" fill="#fff4d2" />
              <g stroke="#692536" transform="scale(.75)">
                {parcels.Picnic}
              </g>
            </g>
          )}
          {game === 'Dance' && <path fill="none" stroke="#ffe58f" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 8" d="M72 76q43 15 86 0M94 97q21 9 42 0" />}
        </svg>
        {neighbours.map(({ pet, x, y }, i) => {
          const turn = (i - leader + neighbours.length) % neighbours.length;
          return (
            <button
              type="button"
              key={pet}
              title={crew.names[pet]}
              aria-label={crew.names[pet]}
              aria-pressed={pet === selected}
              style={{ left: `${(100 * x) / 230}%`, top: `${(100 * y) / 136}%`, '--crew-color': colors[pet] } as CSSProperties}
              onClick={() => {
                choose(i);
                play('Hello');
              }}
            >
              <span key={`${leader}-${game}`} style={{ animationDelay: `${turn * beat}s` }}>
                <Preview pet={pet} outfit={crew.outfits[pet] ?? {}} evolved={crew.evolved.includes(pet)} shiny={crew.shiny.includes(pet)} animate={false} />
              </span>
            </button>
          );
        })}
        <svg key={`${game}-${leader}`} viewBox="0 0 230 136" aria-hidden="true" stroke="#432236" strokeWidth="1.5" strokeLinejoin="round">
          {neighbours.map(({ pet, x, y }, i) => {
            const next = neighbours[(i + 1) % neighbours.length]!;
            const turn = (i - leader + neighbours.length) % neighbours.length;
            return (
              <g key={pet} transform={`translate(${x} ${y - 15})`}>
                <g className="village-pass" style={{ '--dx': `${next.x - x}px`, '--dy': `${next.y - y}px`, animationDelay: `${turn * beat}s` } as CSSProperties}>
                  {parcels[game]}
                </g>
              </g>
            );
          })}
        </svg>
      </div>
      <div className="village-games" role="group" aria-label="Village activities">
        {games.map(activity => (
          <button type="button" key={activity} aria-pressed={game === activity} onClick={() => play(game === activity ? 'Hello' : activity)}>
            {activity}
          </button>
        ))}
      </div>
      <div className="village-visit">
        <strong className="ellipsis" aria-live="polite">
          {name}
        </strong>
        <button type="button" aria-label={`Visit ${name}`} onClick={() => visit(selected)}>
          Visit for care
        </button>
      </div>
    </>
  );
}
