import { useState, type CSSProperties } from 'react';
import { colors, Preview, type Crew } from './CompanionCrew.tsx';
import { pets, shinyNames, shinyOdds, toggleShiny, type Pet } from './companionCrew.ts';
import './companionShiny.css';

export const shinyColors: Record<Pet, string> = {
  orange: '#ff78b7',
  mint: '#36c7ff',
  gold: '#b67aff',
  purple: '#ffbd38',
  blue: '#43e999',
};

function Markings({ pet }: { pet: Pet }) {
  switch (pet) {
    case 'orange':
      return (
        <g stroke="#ffd4e6">
          <path d="M130 55C100 42 123 26 130 39 137 26 160 42 130 55Z" />
          <path fill="#be3476" stroke="none" d="M130 52l-6-9h12z" />
          <path d="M103 102c-17-10-5-17 0-10 5-7 17 0 0 10zm54 0c-17-10-5-17 0-10 5-7 17 0 0 10z" />
          <path fill="#fff" stroke="none" d="M128 73l2-5 2 5 5 2-5 2-2 5-2-5-5-2z" />
        </g>
      );
    case 'mint':
      return (
        <g stroke="#bdfaff">
          <path d="M130 25q-22 27 0 28 22-1 0-28z" />
          <path fill="none" d="M125 45q0-5 3-7" strokeWidth="3" />
          <path fill="#2477cc" d="M97 92q6-14 13-9-10 4 0 15-8 6-13-6zm66 0q-6-14-13-9 10 4 0 15 8 6 13-6z" />
          <circle cx="130" cy="72" r="5" />
          <circle cx="119" cy="68" r="2" fill="#fff" />
          <circle cx="140" cy="66" r="3" fill="#fff" />
        </g>
      );
    case 'gold':
      return (
        <g stroke="#ecd2ff">
          <path d="M130 25l10 16-10 15-10-15zM103 79l7 11-7 11-7-11zm54 0 7 11-7 11-7-11z" />
          <path stroke="none" fill="#632ba9" d="M130 29v23l7-11zM103 83v14l5-7zm54 0v14l5-7z" />
          <path fill="#fbf1ff" stroke="none" d="M122 68l8-7 8 7-8 10z" />
        </g>
      );
    case 'purple':
      return (
        <g stroke="#fff2a1">
          <path d="M130 24l4 10 9-5-4 10 10 4-10 4 4 10-9-5-4 10-4-10-9 5 4-10-10-4 10-4-4-10 9 5z" />
          <circle cx="130" cy="43" r="7" fill="#f47728" />
          <path fill="none" strokeWidth="3" d="M102 86l-3-5m3 10h-5m7 5-4 5m58-15 3-5m-3 10h5m-7 5 4 5" />
          <path d="M122 70q8-12 16 0l-8 6z" />
        </g>
      );
    case 'blue':
      return (
        <g stroke="#caffcc">
          <path d="M139 30a14 14 0 1 0 5 18q-20 6-5-18z" />
          <path d="M97 99q5-22 16-18-10 4-5 11l-11 7zm66 0q-5-22-16-18 10 4 5 11l11 7z" />
          <path fill="none" strokeWidth="3" d="M117 68q6-6 13 0t13 0m-19 6 6 3 6-3" />
        </g>
      );
  }
}

export function ShinyArt({ pet, animate }: { pet: Pet; animate: boolean }) {
  return (
    <g className={animate ? 'shiny-idle' : undefined} fill={shinyColors[pet]} stroke="none" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
      <Markings pet={pet} />
      <path className="shiny-glint" stroke="#fff" d="M79 53l3 8 7 3-7 3-3 8-3-8-7-3 7-3z" />
      <path className="shiny-glint" fill="#fff" d="M184 44l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
    </g>
  );
}

function palette(color: string): CSSProperties {
  return { '--crew-color': color, '--accent': color } as CSSProperties;
}

export function ShinyPanel({ crew }: { crew: Crew }) {
  const [pet, select] = useState(crew.favourite);
  const found = crew.discovered.includes(pet);
  const wearing = crew.shiny.includes(pet);
  const outfit = crew.outfits[pet] ?? {};
  const evolved = crew.evolved.includes(pet);
  const remaining = shinyOdds - crew.drySpell;
  return (
    <>
      <div className="shiny-choices" role="group" aria-label="Preview shinies">
        {pets.map(choice => (
          <button
            key={choice}
            type="button"
            title={shinyNames[choice]}
            aria-label={`Preview ${shinyNames[choice]}`}
            aria-pressed={choice === pet}
            style={palette(shinyColors[choice])}
            onClick={() => select(choice)}
          >
            <Preview pet={choice} outfit={{}} shiny />
          </button>
        ))}
      </div>
      <div className="shiny-compare" style={palette(colors[pet])} aria-live="polite">
        <div>
          <Preview pet={pet} outfit={outfit} evolved={evolved} />
          <p className="ellipsis">{crew.names[pet]}</p>
        </div>
        <div style={palette(shinyColors[pet])}>
          <Preview pet={pet} outfit={outfit} evolved={evolved} shiny animate />
          <strong>{shinyNames[pet]}</strong>
        </div>
      </div>
      <div className="shiny-status" style={palette(shinyColors[pet])}>
        <span>
          {crew.discovered.length}/{pets.length} found
        </span>
        {found ? (
          <button type="button" onClick={() => crew.change({ shiny: toggleShiny(crew, pet) })}>
            {wearing ? 'Use original' : 'Use shiny'}
          </button>
        ) : (
          <strong>Not found yet</strong>
        )}
      </div>
      {crew.discovered.length < pets.length && (
        <p className="shiny-odds">
          1 in {shinyOdds} per completed task. New shiny guaranteed within {remaining} more.
        </p>
      )}
    </>
  );
}
