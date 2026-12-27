import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Achievements } from './CompanionAchievements.tsx';
import { CarePanel } from './CompanionCare.tsx';
import { ShinyArt, ShinyPanel, shinyColors } from './CompanionShiny.tsx';
import { Village } from './CompanionVillage.tsx';
import { EvolutionArt, EvolutionPanel } from './CompanionEvolution.tsx';
import { HabitatEditor } from './CompanionHabitat.tsx';
import { RewardHistory } from './CompanionRewards.tsx';
import type { CompanionState } from '../shared/companion.ts';
import {
  collectionOf,
  gear,
  habitat,
  newCrew,
  pets,
  progressCrew,
  requirement,
  restoreCrew,
  shinyNames,
  slotOf,
  toggleGear,
  type CrewRecord,
  type Gear,
  type Outfit,
  type Pet,
  type Reward,
  type Slot,
} from './companionCrew.ts';
import { OutfitArt } from './CompanionOutfit.tsx';
import { Icon } from './Icon.tsx';
import './companionCrew.css';

const key = 'arkride.companion.crew.v1';
export const colors = { orange: '#ff892f', mint: '#64e4b6', gold: '#ffda42', purple: '#c49bff', blue: '#68bcff' };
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
  acknowledge: (items: readonly Reward[]) => void;
  unsaved: boolean;
}

function readCrew() {
  try {
    const saved = localStorage.getItem(key);
    if (saved) return restoreCrew(JSON.parse(saved), Date.now());
  } catch {
    /* An unavailable store still allows in-memory play. */
  }
  return newCrew(Date.now());
}

/** Satellite windows only observe the primary's saved crew and native route phase. */
export function CompanionGuest({ pet }: { pet: Pet }) {
  const [record, set] = useState(readCrew);
  const [phase, update] = useState(location.hash);
  useLayoutEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === key || event.key === null) set(readCrew());
    }
    const route = () => update(location.hash);
    window.addEventListener('storage', sync);
    window.addEventListener('hashchange', route);
    route();
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('hashchange', route);
    };
  }, []);
  return (
    <div className="companion-guest" data-phase={phase} role="img" aria-label={record.names[pet]}>
      <Preview pet={pet} outfit={record.outfits[pet] ?? {}} evolved={record.evolved.includes(pet)} shiny={record.shiny.includes(pet)} />
      {phase === '#visit' && (
        <>
          <svg className="guest-heart" width="17" height="16" viewBox="0 0 18 16" aria-hidden="true">
            <path fill="#ff829f" stroke="#fff1f5" d="M9 15 2 8C-2 2 5-2 9 4c4-6 11-2 7 4Z" />
          </svg>
          <span>{record.names[pet]}</span>
        </>
      )}
    </div>
  );
}

export function useCrew(state: CompanionState): Crew {
  const [record, set] = useState<CrewRecord>(readCrew);
  const [unsaved, warn] = useState(false);
  const [day, setDay] = useState(() => new Date().toDateString());
  useEffect(() => {
    let timer: number;
    function schedule() {
      clearTimeout(timer);
      const now = new Date();
      setDay(now.toDateString());
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      // Recalculate after sleep or a time-zone change even if this floating window never receives focus.
      timer = window.setTimeout(schedule, Math.min(midnight.getTime() - now.getTime(), 3_600_000));
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    document.addEventListener('resume', schedule);
    window.addEventListener('pageshow', schedule);
    window.addEventListener('focus', schedule);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
      document.removeEventListener('resume', schedule);
      window.removeEventListener('pageshow', schedule);
      window.removeEventListener('focus', schedule);
    };
  }, []);
  useEffect(() => set(current => progressCrew(current, state)), [state, day]);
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
    style: { '--crew-color': (record.shiny.includes(record.favourite) ? shinyColors : colors)[record.favourite] } as CSSProperties,
    change: patch => set(current => ({ ...current, ...patch })),
    acknowledge: items => set(current => ({ ...current, pending: current.pending.filter(item => !items.includes(item)) })),
    unsaved,
  };
}

function Portrait({ pet, shiny }: { pet: Pet; shiny: boolean }) {
  return (
    <svg viewBox="0 0 36 34" width="32" height="30" aria-hidden="true" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" fill="var(--panel)">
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
      {shiny && <path d="M29 1l1.7 4.3L35 7l-4.3 1.7L29 13l-1.7-4.3L23 7l4.3-1.7Z" fill="currentColor" stroke="var(--panel)" strokeWidth="1" />}
    </svg>
  );
}

const dashboard = [
  ['Care', 'M8 14 2 8C-2 2 5 0 8 5c3-5 10-3 6 3z'],
  ['Village', 'M1 14h14M2 14V8l3-3 3 3v6m0-7V4l3-3 3 3v10M5 11v3m6-6v1'],
  ['Home', 'M1 8l7-6 7 6M3 7v7h10V7M7 14V9h2v5'],
  ['Evolutions', 'M6 3l1.5 4L12 9l-4.5 1.5L6 15l-1.5-4.5L1 9l3.5-2zM13 1v4m-2-2h4'],
  ['Shinies', 'M1 6l3-4h8l3 4-7 8zM1 6h14M8 14 5 6l3-4 3 4z'],
  ['Rewards', 'M1 6h14v3H1zM3 9v5h10V9M8 6v8M8 6C1 6 2-2 8 6C14-2 15 6 8 6'],
  ['Achievements', 'M4 2h8v4a4 4 0 0 1-8 0zM4 4H1q0 5 4 5m7-5h3q0 5-4 5M8 10v4m-3 0h6'],
] as const;
type Section = (typeof dashboard)[number][0];
export function CrewPanel({ crew, close, initial = 'Crew' }: { crew: Crew; close: () => void; initial?: 'Crew' | 'Rewards' }) {
  const [page, show] = useState<'Crew' | 'Wardrobe' | 'Scrapbook' | Section | { tryOn: Gear } | { visit: Pet }>(initial);
  const [subview, navigate] = useState<'Friends' | 'Weather'>();
  const preview = typeof page === 'object' && 'tryOn' in page;
  const visit = typeof page === 'object' && 'visit' in page;
  const title = preview ? 'Wardrobe' : visit ? 'Care' : page;
  const lastLink = useRef<HTMLButtonElement | null>(null);
  const sections = useRef<HTMLElement>(null);
  const previous = useRef(page);
  useLayoutEffect(() => {
    if (page === 'Achievements' && typeof previous.current === 'object') lastLink.current?.focus();
    if (page === 'Crew' && typeof previous.current === 'string') sections.current?.querySelector<HTMLButtonElement>(`[data-section="${previous.current}"]`)?.focus();
    previous.current = page;
  }, [page]);
  const back = preview ? 'Achievements' : visit || subview ? 'Village' : 'Crew';
  function goBack() {
    if (subview) navigate(undefined);
    else show(back);
  }
  const nested = page !== 'Crew' && page !== 'Wardrobe' && page !== 'Scrapbook';
  const { names, favourite, change } = crew;
  return (
    <section
      className="crew-panel"
      aria-label="Companion crew"
      onKeyDown={event => {
        if (nested && event.key === 'Escape') {
          event.stopPropagation();
          goBack();
        }
      }}
    >
      <header>
        {nested ? (
          <>
            <button key={`back-${back}`} type="button" autoFocus aria-label={`Back to ${back}`} onClick={goBack}>
              <Icon name="back" />
            </button>
            <strong>{subview ?? title}</strong>
          </>
        ) : (
          (['Crew', 'Wardrobe', 'Scrapbook'] as const).map(label => (
            <button type="button" key={label} aria-pressed={page === label} onClick={() => show(label)}>
              {label}
            </button>
          ))
        )}
        <button type="button" aria-label="Close crew" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      {(page === 'Achievements' || preview) && (
        <div className="crew-scroll" hidden={preview}>
          <Achievements
            crew={crew}
            tryOn={item => {
              lastLink.current = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
              show({ tryOn: item });
            }}
          />
        </div>
      )}
      {page !== 'Achievements' && (
        <div className="crew-scroll" key={title}>
          {crew.unsaved && <p role="alert">Can’t save changes on this device.</p>}
          {page === 'Crew' ? (
            <>
              <div className="crew-portraits" role="group" aria-label="Choose favourite">
                {pets.map(pet => {
                  const shiny = crew.shiny.includes(pet);
                  const label = `${names[pet]} · ${pet} ${roles[pet]}${shiny ? ` · ${shinyNames[pet]}` : ''}`;
                  return (
                    <button
                      type="button"
                      key={pet}
                      aria-label={label}
                      title={label}
                      aria-pressed={pet === favourite}
                      style={{ color: (shiny ? shinyColors : colors)[pet] }}
                      onClick={() => change({ favourite: pet })}
                    >
                      <Portrait pet={pet} shiny={shiny} />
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
              <nav ref={sections} className="crew-dashboard" aria-label="Crew activities">
                {dashboard.map(([section, path]) => (
                  <button key={section} type="button" data-section={section} onClick={() => show(section)}>
                    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={path} />
                    </svg>
                    {section}
                  </button>
                ))}
                <label className="crew-weather">
                  <input type="checkbox" checked={crew.rain} onChange={event => change({ rain: event.target.checked })} /> Rainy day
                </label>
              </nav>
            </>
          ) : page === 'Village' ? (
            <Village crew={crew} visit={pet => show({ visit: pet })} subview={subview} navigate={navigate} />
          ) : page === 'Care' || visit ? (
            <CarePanel crew={crew} pet={visit ? page.visit : favourite} />
          ) : page === 'Shinies' ? (
            <ShinyPanel crew={crew} />
          ) : page === 'Home' ? (
            <HabitatEditor key={crew.project} crew={crew} />
          ) : page === 'Evolutions' ? (
            <EvolutionPanel crew={crew} />
          ) : page === 'Rewards' ? (
            <RewardHistory crew={crew} />
          ) : preview || page === 'Wardrobe' ? (
            <Wardrobe crew={crew} initial={preview ? page.tryOn : undefined} />
          ) : (
            <>
              <p>{crew.groupUnlocked ? 'Rare group routine unlocked' : 'Five workers unlock a group routine'}</p>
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
      )}
    </section>
  );
}

function groupOf(item: Gear) {
  const collection = collectionOf(item);
  return collection === 'Classic' || collection === 'Legendary' ? collection : 'Seasonal';
}

const groups = ['Classic', 'Seasonal', 'Legendary'] as const;
const choices = Object.groupBy(gear, item => `${slotOf(item)}:${groupOf(item)}`);

function Wardrobe({ crew, initial }: { crew: Crew; initial?: Gear }) {
  const { favourite, names, earned } = crew;
  const outfit = crew.outfits[favourite] ?? {};
  const [item, select] = useState<Gear>(initial ?? outfit.costume ?? 'Star cape');
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    grid.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [item]);
  const [removed, setRemoved] = useState(false);
  const slot = slotOf(item);
  const group = groupOf(item);
  function browse(nextSlot: Slot, nextGroup: typeof group) {
    const worn = outfit[nextSlot];
    const options = choices[`${nextSlot}:${nextGroup}`]!;
    select(worn && options.includes(worn) ? worn : options[0]!);
    setRemoved(false);
  }
  const wearing = outfit[slot] === item;
  const locked = !earned.includes(item);
  return (
    <>
      <div className="wardrobe-slots" role="group" aria-label="Outfit slot">
        {(['costume', 'accessory'] as const).map(category => (
          <button key={category} type="button" aria-pressed={slot === category} onClick={() => browse(category, category === 'accessory' && group === 'Legendary' ? 'Classic' : group)}>
            {category === 'costume' ? 'Costumes' : 'Accessories'}
          </button>
        ))}
      </div>
      <div className="wardrobe-preview">
        <Preview animate pet={favourite} evolved={crew.evolved.includes(favourite)} shiny={crew.shiny.includes(favourite)} outfit={!removed && !wearing ? { ...outfit, [slot]: item } : outfit} />
        <div className="wardrobe-caption">
          <div aria-live="polite">
            <p className="ellipsis">
              {group === 'Seasonal' ? collectionOf(item) : names[favourite]} · {wearing ? 'Wearing' : 'Preview'}
            </p>
            <strong>{removed ? 'Nothing worn' : item}</strong>
          </div>
          {!removed && (
            <button
              type="button"
              className="wardrobe-action"
              disabled={locked}
              onClick={() => {
                crew.change({ outfits: toggleGear(crew, item) });
                if (wearing) setRemoved(true);
              }}
            >
              {locked ? `Locked · ${requirement(item, crew)}` : wearing ? 'Take off' : 'Wear'}
            </button>
          )}
        </div>
      </div>
      <div className="wardrobe-slots wardrobe-groups" role="group" aria-label="Collection">
        {groups.map(category => (
          <button type="button" key={category} aria-pressed={group === category} onClick={() => browse(category === 'Legendary' ? 'costume' : slot, category)}>
            {category}
          </button>
        ))}
      </div>
      <div ref={grid} className="wardrobe-grid" key={`${slot}:${group}`} role="group" aria-label="Try on">
        {choices[`${slot}:${group}`]!.map(choice => {
          const worn = outfit[slot] === choice;
          const available = earned.includes(choice);
          const label = available ? (worn ? `${choice} · Wearing` : choice) : `${choice} · Locked · ${requirement(choice, crew)}`;
          return (
            <button
              key={choice}
              type="button"
              data-gear={choice}
              aria-pressed={!removed && item === choice}
              title={label}
              aria-label={label}
              onClick={() => {
                select(choice);
                setRemoved(false);
              }}
            >
              <Preview pet={favourite} evolved={crew.evolved.includes(favourite)} shiny={crew.shiny.includes(favourite)} outfit={{ [slot]: choice }} />
              {worn ? (
                <Icon name="check" />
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

/** Static resting pose; the dressing room and desktop share signatures and outfit layers. */
export function Preview({ pet, outfit, animate = false, evolved = false, shiny = false }: { pet: Pet; outfit: Outfit; animate?: boolean; evolved?: boolean; shiny?: boolean }) {
  return (
    <svg className="wardrobe-pet" viewBox="54 16 152 126" aria-hidden="true" style={{ '--crew-color': (shiny ? shinyColors : colors)[pet] } as CSSProperties}>
      <path className="solid" d="M130 60V45" />
      <circle className="bulb" cx="130" cy="43" r="5" />
      <rect className="solid" x="112" y="124" width="14" height="14" rx="6" />
      <rect className="solid" x="134" y="124" width="14" height="14" rx="6" />
      <path className="ring" d="M84 100a46 11 0 0 1 92 0" />
      <circle className="shell" cx="130" cy="94" r="35" />
      <path className="shine" d="M103 82a30 30 0 0 1 17-20" />
      <rect className="face" x="105" y="75" width="50" height="31" rx="14" />
      <ellipse className="eye" cx="119" cy="89" rx="4.5" ry="6" />
      <ellipse className="eye" cx="141" cy="89" rx="4.5" ry="6" />
      <path className="ring" d="M84 100a46 11 0 0 0 92 0" />
      <g className="crew-art" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="#15141a">
        {evolved ? <EvolutionArt pet={pet} animate={animate} /> : <Signature pet={pet} outfit={outfit} />}
        {shiny && <ShinyArt pet={pet} animate={animate} />}
        <OutfitArt outfit={outfit} animate={animate} />
      </g>
      <circle className="shell" cx="88" cy="106" r="8.5" />
      <circle className="shell" cx="172" cy="106" r="8.5" />
    </svg>
  );
}

function Signature({ pet, outfit }: { pet: Pet; outfit: Outfit }) {
  const { costume, accessory } = outfit;
  const head =
    costume !== 'Dragon suit' &&
    costume !== 'Rocket suit' &&
    accessory !== 'Pumpkin hat' &&
    accessory !== 'Santa hat' &&
    accessory !== 'Captain’s hat' &&
    accessory !== 'Wizard hat' &&
    accessory !== 'Flower crown' &&
    accessory !== 'Pilot goggles' &&
    accessory !== 'Sprout';
  const prop = !costume && accessory !== 'Bow tie';
  switch (pet) {
    case 'orange':
      return (
        <>
          {head && <path d="M112 70l6-9h24l6 9zM125 65h10" />}
          {prop && (
            <g className="crew-check">
              <rect x="151" y="101" width="19" height="23" rx="3" />
              <path d="M156 101v-3h9v3m-9 7 2 2 4-5m-6 11h9" />
            </g>
          )}
        </>
      );
    case 'mint':
      return (
        <>
          {head && <path d="M119 62Q102 67 99 48Q116 48 119 62M135 59Q138 45 154 47Q151 62 135 59" />}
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
          {head && <path fill="currentColor" d="M103 72L94 49l17 12 5-13 8 12m15 1 6-15 4 16 19-13-10 25" />}
          {prop && <path fill="currentColor" d="M98 90l-15-11 6 11-10 1 18 8m65-9 15-11-6 11 10 1-18 8" />}
        </g>
      );
    case 'purple':
      return (
        <>
          {head && <path d="M101 75L93 49l26 13M159 75l8-26-26 13" />}
          <path fill="none" d="M108 89a11 11 0 1 0 22 0a11 11 0 1 0-22 0M130 89a11 11 0 1 0 22 0a11 11 0 1 0-22 0" />
          {prop && (
            <>
              <path d="M130 112q-13-8-30-6l4 21q14-1 26 6 12-7 26-6l4-21q-17-2-30 6v21z" />
              <path className="crew-page" d="M130 112l20-10-1 18-19 12z" fill="#eadfff" />
            </>
          )}
        </>
      );
    case 'blue':
      return (
        <>
          {head && <path d="M103 73V54h8v12m38 0V54h8v19M99 74h62l-4-6h-54z" />}
          {prop && (
            <g className="crew-cog">
              <path d="M130 108v20m-10-10h20m-17-7 14 14m0-14-14 14" strokeWidth="4" />
              <circle cx="130" cy="118" r="6" strokeWidth="3" />
            </g>
          )}
          {accessory !== 'Backpack' && <path d="M97 83H87v19h10m66-19h10v19h-10" />}
        </>
      );
  }
}

export function ProjectSouvenir({ crew }: { crew: Crew }) {
  if (!crew.project) return null;
  const { color, souvenir } = habitat(crew.project);
  const collected = crew.souvenirs.includes(crew.project);
  return (
    <g
      transform={crew.rooms[crew.project] ? 'translate(219 68) scale(.86)' : 'translate(75 137)'}
      stroke={color}
      fill="#15141a"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
    >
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

export function CrewArt({ crew, animate }: { crew: Crew; animate: boolean }) {
  const outfit = crew.outfits[crew.favourite] ?? {};
  return (
    <g className="crew-art" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="#15141a" pointerEvents="none">
      {crew.evolved.includes(crew.favourite) ? <EvolutionArt pet={crew.favourite} animate={animate} /> : <Signature pet={crew.favourite} outfit={outfit} />}
      {crew.shiny.includes(crew.favourite) && <ShinyArt pet={crew.favourite} animate={animate} />}
      <OutfitArt outfit={outfit} animate={animate} />
    </g>
  );
}
