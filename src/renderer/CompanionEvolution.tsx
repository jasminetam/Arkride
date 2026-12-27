import { useState, type CSSProperties } from 'react';
import { colors, Preview, type Crew } from './CompanionCrew.tsx';
import { forms, pets, toggleEvolution, unlocked, unlockHint, type Pet } from './companionCrew.ts';
import './companionEvolution.css';

const traits = {
  orange: { idle: ['wave', 'lookAround'], detail: 'Salutes, then scans the horizon.' },
  mint: { idle: ['meditate', 'breathe'], detail: 'Grows leaves with each deep breath.' },
  gold: { idle: ['hop', 'twirl'], detail: 'Hops and spins in a flash of lightning.' },
  purple: { idle: ['peek', 'chaseSpark'], detail: 'Reads the stars and chases sparks.' },
  blue: { idle: ['juggle', 'stretch'], detail: 'Juggles, stretches and builds bots.' },
};

export function personality(pet: Pet, turn: number): string {
  const { idle } = traits[pet];
  return idle[turn % idle.length]!;
}

function Form({ pet }: { pet: Pet }) {
  switch (pet) {
    case 'orange':
      return (
        <g fill="#682f26" stroke="#ffb251">
          <path d="M97 74 82 51l24 7 13-17 11 12 11-12 13 17 24-7-15 23-33-10z" />
          <path fill="#e85a28" d="M100 72q30-27 60 0l-30-4zM98 98l-18 3-6 16 27-6zm64 0 18 3 6 16-27-6z" />
          <path stroke="#fff2a1" fill="#ffd249" d="M130 50l4 8 8 3-8 3-4 8-4-8-8-3 8-3zM109 79l15 2m27-2-15 2" />
          <path d="M111 111l19 10 19-10m-33 9 14 8 14-8" fill="none" strokeWidth="4" />
          <g className="marshal-salute">
            <path d="M173 103l12-3-1-22-27-8-2 8 17 8z" fill="#ffd987" />
            <path d="M170 93l17-3 1 11-16 3z" />
          </g>
        </g>
      );
    case 'mint':
      return (
        <g fill="#175947" stroke="#89f6bb">
          <path d="M105 80q-21-5-25-36 23 0 35 20M155 80q21-5 25-36-23 0-35 20" />
          <g className="sage-grow" fill="#3ba876">
            <path d="M130 66q-26 0-28-26 22 4 28 26 26 0 28-26-22 4-28 26z" />
            <path d="M130 64q-19-19 0-39 19 20 0 39z" />
            <path d="M130 58V40" />
          </g>
          <path fill="#daffb0" d="M130 69l4 6-4 6-4-6zM108 94l6 5m38-5-6 5" />
          <path d="M101 100q23 3 29 30-23-4-29-30zm58 0q-23 3-29 30 23-4 29-30z" />
          <circle cx="130" cy="114" r="6" fill="#def9a3" />
        </g>
      );
    case 'gold':
      return (
        <g stroke="#ffe77b" fill="#ee8427">
          <path d="M98 84 76 50l29 11-6-22 28 22m35 23 22-34-29 11 6-22-28 22M99 99l-23-10 14 24 21 7m50-21 23-10-14 24-21 7" />
          <path fill="#fff9bd" d="M133 32l-21 27h15l-4 16 24-27h-16zM104 92l7 6-9 2m54-8-7 6 9 2" />
          <path d="M106 108l24 15 24-15" strokeWidth="5" fill="none" />
          <path className="comet-dash" d="M68 68h26l-11 8h16L66 89l10-12H68zm94 8 30-11-10 10h10l-29 13 10-12z" fill="#ffffc2" />
        </g>
      );
    case 'purple':
      return (
        <g stroke="#dcbfff" fill="#3e285d">
          <path d="M99 83Q79 67 85 43l34 19m42 21q20-16 14-40l-34 19" />
          <path d="M107 89a12 12 0 1 0 24 0 12 12 0 1 0-24 0m22 0a12 12 0 1 0 24 0 12 12 0 1 0-24 0" fill="none" />
          <path d="M130 115q-14-12-32-9l6 22q14-2 26 6 12-8 26-6l6-22q-18-3-32 9v19z" />
          <path className="scribe-page" fill="#eee0ff" d="M130 114l20-11-2 17-18 13z" />
          <g className="scribe-stars" fill="#ffecaa" stroke="#ffecaa">
            <path d="M90 44l19-12 21 16 20-20 20 16" fill="none" />
            <circle cx="109" cy="32" r="3" />
            <circle cx="150" cy="28" r="3" />
            <path d="M130 39l3 7 7 2-7 3-3 7-3-7-7-3 7-2z" />
          </g>
        </g>
      );
    case 'blue':
      return (
        <g stroke="#84ceff" fill="#243e6a">
          <path d="M97 81H82v20h15m66-20h15v20h-15M102 69V44h11v19h34V44h11v25z" />
          <path d="M94 76l9-14h54l9 14-36-6zM104 106l12 19h28l12-19-26 6z" fill="#396ba3" />
          <path stroke="#a8faff" strokeWidth="4" d="M99 86v8m62-8v8m-42-29h22m-17 53h12" />
          <g className="titan-claw">
            <path d="M101 58 88 36H69v17h8V43h7l10 21z" />
            <path d="M66 51h15l3 8-5 6m-13-14-3 8 5 6" fill="none" strokeWidth="4" />
          </g>
          <g className="titan-bot">
            <rect x="63" y="69" width="21" height="15" rx="4" fill="#3079b4" />
            <path d="M69 75v3m9-3v3" stroke="#cffcff" strokeWidth="3" />
          </g>
        </g>
      );
  }
}

export function EvolutionArt({ pet, animate }: { pet: Pet; animate: boolean }) {
  return (
    <g className={animate ? 'evolution-idle' : undefined}>
      <Form pet={pet} />
    </g>
  );
}

function tint(pet: Pet): CSSProperties {
  return { '--crew-color': colors[pet], '--accent': colors[pet] } as CSSProperties;
}

export function EvolutionPanel({ crew }: { crew: Crew }) {
  const [pet, inspect] = useState(crew.favourite);
  const active = crew.evolved.includes(pet);
  const earned = unlocked(crew, pet);
  return (
    <>
      <div className="evolution-pets" role="group" aria-label="Preview forms">
        {pets.map(choice => (
          <button key={choice} type="button" aria-label={`Preview ${forms[choice]}`} aria-pressed={pet === choice} style={tint(choice)} onClick={() => inspect(choice)}>
            <Preview pet={choice} shiny={crew.shiny.includes(choice)} outfit={{}} evolved />
          </button>
        ))}
      </div>
      <div className="wardrobe-preview" style={tint(pet)} aria-live="polite">
        <Preview pet={pet} shiny={crew.shiny.includes(pet)} outfit={crew.outfits[pet] ?? {}} animate evolved />
        <div className="evolution-copy">
          <p className="ellipsis">
            {crew.names[pet]} · {active ? 'Active' : 'Preview'}
          </p>
          <strong>{forms[pet]}</strong>
          <p>{traits[pet].detail}</p>
        </div>
      </div>
      {!earned ? (
        <p>Locked · {unlockHint(crew, pet)}</p>
      ) : pet !== crew.favourite ? (
        <p>Choose this favourite in Crew to {active ? 'revert' : 'evolve'}.</p>
      ) : (
        <button type="button" className="wardrobe-action" onClick={() => crew.change({ evolved: toggleEvolution(crew, pet) })}>
          {active ? 'Revert' : 'Evolve'}
        </button>
      )}
    </>
  );
}
