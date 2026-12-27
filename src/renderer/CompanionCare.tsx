import { useRef, useState, type CSSProperties } from 'react';
import { colors, Preview, type Crew } from './CompanionCrew.tsx';
import type { Pet } from './companionCrew.ts';
import './companionCare.css';

const treats = ['Berry', 'Cookie', 'Melon'] as const;
type Treat = (typeof treats)[number];
type Action = Treat | 'Pet' | 'Left' | 'Right';

function Snack({ kind }: { kind: Treat }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      {kind === 'Berry' ? (
        <>
          <path fill="#ff6178" d="M12 22C5 20-3 5 12 6c15-1 7 14 0 16" />
          <path fill="#76df87" d="M12 6Q13 0 19 2L15 6l5 3-7-1-2 4-1-4-6 1 5-3-4-4q5-1 7 4" />
          <path stroke="#fff0b6" strokeWidth="2" d="M7 11v2m5 3v2m4-7v2" />
        </>
      ) : kind === 'Cookie' ? (
        <>
          <circle cx="12" cy="12" r="10" fill="#efac57" stroke="#ffe0a1" strokeWidth="2" />
          <path stroke="#753a2a" strokeWidth="4" strokeLinecap="round" d="M8 8h.5M14 16h.5M16 9h.5M7 15h.5" />
        </>
      ) : (
        <>
          <path fill="#ff7475" d="M12 2 1 15Q12 28 23 15Z" />
          <path fill="none" stroke="#84e998" strokeWidth="3" d="M2 15Q12 25 22 15" />
          <path stroke="#542738" strokeWidth="2" d="M12 8v2m-4 2v2m8-2v2" />
        </>
      )}
    </svg>
  );
}

function Ball() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="9" fill="#ffc654" />
      <path fill="#f56354" d="M1 10A9 9 0 0 1 10 1Q6 7 1 10M19 10A9 9 0 0 1 10 19Q12 13 19 10" />
      <path stroke="white" fill="none" strokeWidth="2" d="M3 15Q6 6 15 3" />
    </svg>
  );
}

export function CarePanel({ crew, pet }: { crew: Crew; pet: Pet }) {
  const name = crew.names[pet];
  const [{ action, turn }, setReaction] = useState<{ action?: Action; turn: number }>({ turn: 0 });
  const last = useRef<{ x: number; y: number } | null>(null);
  const play = (action: Action) => setReaction(previous => ({ action, turn: previous.turn + 1 }));
  const fetch = action === 'Left' || action === 'Right';
  const feedback = {
    Berry: 'loves the berry!',
    Cookie: 'crunches the cookie!',
    Melon: 'slurps the melon!',
    Pet: turn % 2 ? 'leans in!' : 'purrs softly!',
    Left: 'fetched it from the left!',
    Right: 'fetched it from the right!',
  };
  return (
    <div className="care" style={{ '--crew-color': colors[pet] } as CSSProperties}>
      <div className="care-status" role="status">
        <strong>{name}</strong> {action ? feedback[action] : '· Tap or rub to pet'}
      </div>
      <div className="care-field">
        <svg viewBox="0 0 228 100" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="190" cy="25" r="12" fill="#ffe399" />
          <path fill="#313f59" d="M0 46Q30 12 66 44T154 50Q202 30 228 45V100H0Z" />
          <path fill="#24515b" d="M0 44Q55 93 155 53T228 41V100H0Z" />
          <path fill="#357167" d="M0 68Q57 50 140 68T228 61V100H0Z" />
          <ellipse cx="114" cy="89" rx="42" ry="5" fill="#204849" />
          <path stroke="#93c392" strokeWidth="2" fill="none" d="M9 82l5 5 1-8m36-10 4 5 3-7m121 15 2 6 5-5m23-12 4 4 1-8" />
          <path stroke="#fff0af" strokeLinecap="round" strokeWidth="3" d="M24 83h2m15 8h1m153-8h2m-176-62h.2m29 11h.2m99-19h.2" />
        </svg>
        <button
          className="care-touch"
          aria-label={`Pet ${name}`}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            last.current = { x: event.clientX, y: event.clientY };
            play('Pet');
          }}
          onPointerMove={event => {
            const point = last.current;
            if (!point || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
            if (Math.hypot(event.clientX - point.x, event.clientY - point.y) >= 32) {
              last.current = { x: event.clientX, y: event.clientY };
              play('Pet');
            }
          }}
          onLostPointerCapture={() => {
            last.current = null;
          }}
          onClick={event => {
            if (event.detail === 0) play('Pet');
          }}
        >
          <span key={turn} className="care-response" data-action={action} style={{ '--reach': action === 'Left' ? '-65px' : '65px' } as CSSProperties}>
            <Preview pet={pet} outfit={crew.outfits[pet] ?? {}} evolved={crew.evolved.includes(pet)} shiny={crew.shiny.includes(pet)} animate={false} />
            {action === 'Pet' ? (
              <svg className="care-love" viewBox="0 0 110 60" aria-hidden="true" fill="#ff829f">
                <path d="M14 31C-9 14 10 9 14 18C18 9 37 14 14 31M92 21C72 5 89 3 92 9C95 3 112 5 92 21M99 41C85 30 96 28 99 33C102 28 113 30 99 41" />
              </svg>
            ) : fetch ? (
              <span className="care-ball">
                <Ball />
              </span>
            ) : (
              action && (
                <>
                  <span className="care-bite">
                    <Snack kind={action} />
                  </span>
                  <svg className="care-crumbs" aria-hidden="true" viewBox="0 0 60 18" stroke="#ffd18a" strokeLinecap="round" strokeWidth="4">
                    <path d="M7 7h1m9 7h1m25-4h1m9-6h1" />
                  </svg>
                </>
              )
            )}
          </span>
        </button>
      </div>
      <div className="care-row">
        Feed
        {treats.map(kind => (
          <button key={kind} onClick={() => play(kind)} aria-label={`Feed ${name} a ${kind.toLowerCase()}`}>
            <Snack kind={kind} />
            {kind}
          </button>
        ))}
      </div>
      <div className="care-row">
        Play
        {(['Left', 'Right'] as const).map(side => (
          <button key={side} onClick={() => play(side)}>
            <Ball /> Toss {side.toLowerCase()}
          </button>
        ))}
      </div>
    </div>
  );
}
