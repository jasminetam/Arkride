import { useEffect, useState, type CSSProperties } from 'react';
import type { CompanionState } from '../shared/companion.ts';
import { gear, habitat, newCrew, pets, progressCrew, type CrewRecord, type Pet } from './companionCrew.ts';
import { Icon } from './Icon.tsx';
import './companionCrew.css';

const key = 'arkride.companion.crew.v1';
const colors = { orange: '#ff892f', mint: '#64e4b6', gold: '#ffda42', purple: '#c49bff', blue: '#68bcff' };
const roles = { orange: 'Organizer', mint: 'Perfectionist', gold: 'Fireball', purple: 'Bookworm', blue: 'Engineer' };
const memories: Record<string, string> = {
  commit: 'Parcel shipped',
  release: 'Release launched',
  bug: 'Bug caught',
  complete: 'Project souvenir',
  pass: 'Tests passed',
  handoff: 'Worker delivery',
  recovery: 'Back on track',
};

export interface Crew extends CrewRecord {
  style: CSSProperties;
  project?: string;
  groupUnlocked: boolean;
  change: (patch: Partial<CrewRecord>) => void;
  unsaved: boolean;
}

export function useCrew(state: CompanionState): Crew {
  const [record, set] = useState<CrewRecord>(() => {
    try {
      const saved = localStorage.getItem(key);
      if (saved) {
        const data = JSON.parse(saved) as CrewRecord;
        if (data && pets.includes(data.favourite) && data.names && [data.bugs, data.earned, data.scrapbook, data.souvenirs].every(Array.isArray)) return data;
      }
    } catch {
      /* An unavailable store still allows in-memory play. */
    }
    return newCrew(Date.now());
  });
  const [unsaved, warn] = useState(false);
  useEffect(() => set(current => progressCrew(current, state)), [state]);
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(record));
      warn(false);
    } catch {
      warn(true);
    }
  }, [record]);
  return {
    ...record,
    project: state.project,
    groupUnlocked: record.earned.includes('Captain’s hat'),
    style: { '--crew-color': colors[record.favourite] } as CSSProperties,
    change: patch => set(current => ({ ...current, ...patch })),
    unsaved,
  };
}

function Portrait({ pet }: { pet: Pet }) {
  return (
    <svg viewBox="0 0 36 34" width="34" height="32" aria-hidden="true" stroke={colors[pet]} strokeWidth="2" strokeLinejoin="round" fill="var(--panel)">
      <path
        d={
          {
            orange: 'M13 11V5h10v6',
            mint: 'M15 11Q5 12 6 3Q15 4 15 11M18 11Q19 3 29 3Q29 12 18 11',
            gold: 'M10 12L6 3l9 6 4-7 3 7 9-5-5 11',
            purple: 'M7 15L4 4l14 6 14-6-4 11',
            blue: 'M8 15V5h5v9m10 0V5h5v10M8 16H2v8h6m20-8h6v8h-6',
          }[pet]
        }
      />
      <rect x="5" y="9" width="26" height="22" rx={pet === 'blue' ? 5 : 11} />
      <path d="M13 18v4m10-4v4" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

export function CrewPanel({ crew, close }: { crew: Crew; close: () => void }) {
  const [page, show] = useState('Crew');
  const { names, favourite, change, wearing, project } = crew;
  const requirements = ['First commit', '5 workers', `${crew.bugs.length}/100 fixes`, 'First release', 'Recovery'];
  return (
    <section className="crew-panel" aria-label="Companion crew">
      <header>
        {['Crew', 'Gear', 'Scrapbook'].map(label => (
          <button type="button" key={label} aria-pressed={page === label} onClick={() => show(label)}>
            {label}
          </button>
        ))}
        <button type="button" aria-label="Close crew" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="crew-scroll">
        {crew.unsaved && <p role="alert">Can’t save changes on this device.</p>}
        {page === 'Crew' ? (
          <>
            <div className="crew-portraits" role="group" aria-label="Choose favourite">
              {pets.map(pet => {
                const label = `${names[pet]} · ${pet} ${roles[pet]}`;
                return (
                  <button type="button" key={pet} aria-label={label} title={label} aria-pressed={pet === favourite} style={{ color: colors[pet] }} onClick={() => change({ favourite: pet })}>
                    <Portrait pet={pet} />
                  </button>
                );
              })}
            </div>
            <label className="crew-name">
              <strong>{roles[favourite]}</strong>
              <input
                key={favourite}
                aria-label="Favourite’s name"
                maxLength={18}
                defaultValue={names[favourite]}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
                }}
                onBlur={event => {
                  const input = event.currentTarget;
                  input.value = input.value.trim() || names[favourite];
                  if (input.value !== names[favourite]) change({ names: { ...names, [favourite]: input.value } });
                }}
              />
            </label>
            <label className="crew-weather">
              <input type="checkbox" checked={crew.rain} onChange={event => change({ rain: event.target.checked })} /> Rainy day
            </label>
            <p>{project ? habitat(project).label : 'Open a project for its habitat'}</p>
          </>
        ) : page === 'Gear' ? (
          <>
            {gear.map((item, i) => {
              const earned = crew.earned.includes(item);
              return (
                <button type="button" key={item} disabled={!earned} aria-pressed={wearing === item} onClick={() => change({ wearing: wearing === item ? null : item })}>
                  {item}
                  <small>{earned ? (wearing === item ? 'Take off' : 'Wear') : requirements[i]}</small>
                </button>
              );
            })}
            <p>{crew.groupUnlocked ? 'Rare group routine unlocked' : 'Five workers unlock a group routine'}</p>
          </>
        ) : (
          <>
            <strong>Souvenirs · {crew.souvenirs.length}</strong>
            {!crew.souvenirs.length && <p>Finish a task to collect a souvenir from its project.</p>}
            {crew.souvenirs.map(id => {
              const place = habitat(id);
              return (
                <p key={id}>
                  <span style={{ color: place.color }}>{place.souvenir}</span> · {place.label}
                </p>
              );
            })}
            <strong>Recent moments</strong>
            {!crew.scrapbook.length && <p>Milestones will appear here.</p>}
            {crew.scrapbook.map(event => (
              <div className="crew-entry" key={event.id}>
                {memories[event.kind]}
                <small>{new Date(event.at).toLocaleDateString()}</small>
                {event.project && <p>{habitat(event.project).label}</p>}
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}

function Signature({ pet }: { pet: Pet }) {
  switch (pet) {
    case 'orange':
      return (
        <>
          <path d="M112 70l6-9h24l6 9z" />
          <path d="M125 65h10" />
          <g className="crew-check">
            <rect x="151" y="101" width="19" height="23" rx="3" />
            <path d="M156 101v-3h9v3m-9 7 2 2 4-5m-6 11h9" />
          </g>
        </>
      );
    case 'mint':
      return (
        <>
          <path d="M119 62Q102 67 99 48Q116 48 119 62M135 59Q138 45 154 47Q151 62 135 59" />
          <g className="crew-lens">
            <path d="M163 99l11 14" strokeWidth="5" />
            <circle cx="156" cy="91" r="12" fill="#8fffff25" strokeWidth="3" />
            <path d="M149 88q2-5 7-5" stroke="white" />
          </g>
        </>
      );
    case 'gold':
      return (
        <g className="crew-dash">
          <path fill="currentColor" d="M103 72L94 49l17 12 5-13 8 12m15 1 6-15 4 16 19-13-10 25M98 90l-15-11 6 11-10 1 18 8m65-9 15-11-6 11 10 1-18 8" />
        </g>
      );
    case 'purple':
      return (
        <>
          <path d="M101 75L93 49l26 13M159 75l8-26-26 13" />
          <path fill="none" d="M108 89a11 11 0 1 0 22 0a11 11 0 1 0-22 0M130 89a11 11 0 1 0 22 0a11 11 0 1 0-22 0" />
          <path d="M130 112q-13-8-30-6l4 21q14-1 26 6 12-7 26-6l4-21q-17-2-30 6v21z" />
          <path className="crew-page" d="M130 112l20-10-1 18-19 12z" fill="#eadfff" />
        </>
      );
    case 'blue':
      return (
        <>
          <path d="M103 73V54h8v12m38 0V54h8v19M97 83H87v19h10m66-19h10v19h-10M99 74h62l-4-6h-54z" />
          <g className="crew-cog">
            <path d="M130 108v20m-10-10h20m-17-7 14 14m0-14-14 14" strokeWidth="4" />
            <circle cx="130" cy="118" r="6" strokeWidth="3" />
          </g>
        </>
      );
  }
}

function Accessory({ item }: { item: CrewRecord['wearing'] }) {
  switch (item) {
    case 'Backpack':
      return (
        <g stroke="#ffbe79" fill="#7d3d29">
          <rect x="79" y="89" width="22" height="35" rx="6" />
          <path d="M79 101h22m-17 5h12v11H84zM85 89v-6h10v6" />
        </g>
      );
    case 'Captain’s hat':
      return (
        <g stroke="#ffdb68" fill="#152749">
          <path fill="#fff5dd" d="M109 65q-13-13 3-15l18-5 18 5q16 2 3 15z" />
          <path d="M109 63h42v6q-21 9-42 0z" />
          <path d="M130 50v10m-5-4q5 8 10 0" stroke="#152749" />
        </g>
      );
    case 'Golden net':
      return (
        <g stroke="#ffd54c" fill="#ffcf4326">
          <path d="M100 121L80 89M62 62l-2 23 21 4M64 71l10 16M72 80l-11 1" />
          <ellipse cx="72" cy="75" rx="17" ry="9" transform="rotate(51 72 75)" />
        </g>
      );
    case 'Rocket suit':
      return (
        <g stroke="#fff0df" fill="#db443b">
          <path d="M96 94l-15 19v15l22-10zm68 0 15 19v15l-22-10zM110 64l20-25 20 25z" />
          <path d="M87 126l3 12 6-14m77 2-3 12-6-14" fill="#ffab33" />
        </g>
      );
    case 'Bandage':
      return (
        <g transform="rotate(-40 105 79)" stroke="#ffdfb3" fill="#ad6543">
          <rect x="92" y="74" width="26" height="10" rx="5" />
          <path d="M102 79h6m-3-3v6" />
        </g>
      );
    case null:
      return null;
  }
}

function Habitat({ project, collected }: { project: string; collected: boolean }) {
  const { color, souvenir } = habitat(project);
  return (
    <g transform="translate(75 137)" stroke={color}>
      <path d="M-28 2q22-7 48 0q-22 5-48 0z" />
      {souvenir === 'Clover' ? (
        <path d="M-12 0q-12-4-11-15 10 0 11 15-1-22 12-22Q0-7-12 0z" />
      ) : souvenir === 'Pearl' ? (
        <path d="M-27-5q5-7 10-1t10 0 10 0M-22-13q4-5 9 0t10 0" />
      ) : souvenir === 'Sunflower' ? (
        <path d="M-27 0Q-10-32 7 0zM-12-15v-6m-9 8-5-5m23 5 5-5" />
      ) : (
        <path d="M-27 0l10-20 7 11 5-6 7 15z" />
      )}
      {collected && (
        <g fill={color} stroke="#fff6cf" strokeWidth="1.3" transform="translate(9 -9)">
          {souvenir === 'Clover' ? (
            <path d="M0 0C-13 1-6-11 0-4 6-11 13 1 0 0Q0 3 3 7" />
          ) : souvenir === 'Pearl' ? (
            <circle r="6" />
          ) : souvenir === 'Sunflower' ? (
            <path d="M0-9l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" />
          ) : (
            <path d="M0-10L6-2 0 7-6-2z" />
          )}
        </g>
      )}
    </g>
  );
}

export function CrewArt({ crew }: { crew: Crew }) {
  return (
    <g className="crew-art" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="#15141a" pointerEvents="none">
      {crew.project && <Habitat project={crew.project} collected={crew.souvenirs.includes(crew.project)} />}
      <Signature pet={crew.favourite} />
      <Accessory item={crew.wearing} />
    </g>
  );
}
