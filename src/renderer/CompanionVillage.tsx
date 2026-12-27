import { useEffect, useState, type CSSProperties } from 'react';
import { colors, Preview, type Crew } from './CompanionCrew.tsx';
import { Friends } from './CompanionFriends.tsx';
import { befriend, bond, friendshipGames, friendshipGoals, type Pet } from './companionCrew.ts';
import { VillageScenery } from './VillageScenery.tsx';
import { villageClimate, weatherOptions, type Climate, type Weather } from './villageScenery.ts';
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
type Game = (typeof games)[number] | 'Hello' | (typeof friendshipGames)[number];

function Cottage({ pet }: { pet: Pet }) {
  return (
    <g stroke="#302337" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" fill="currentColor">
      <ellipse cy="16" rx="23" ry="5" fill="#193e45" stroke="none" />
      <rect x="-16" y="-5" width="32" height="21" rx="4" fill="#ecc898" />
      <path fill="#684147" d="M-4 16V9a4 4 0 0 1 8 0v7z" />
      <path className="village-windows" fill="#fff298" d="M-13 4h6v6h-6zm20 0h6v6H7z" />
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

function Green({ climate }: { climate: Climate }) {
  return (
    <svg viewBox="0 0 230 136" aria-hidden="true">
      <VillageScenery climate={climate} layer="ground" />
      {neighbours.map(({ pet, x, y }) => (
        <g key={pet} color={colors[pet]} transform={`translate(${y < 80 ? x : x < 115 ? 24 : 206} ${y < 80 ? y - 22 : 91})`}>
          <Cottage pet={pet} />
        </g>
      ))}
      <VillageScenery climate={climate} layer="sky" />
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

function useLocalHour() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number;
    function update() {
      clearTimeout(timer);
      const date = new Date();
      setNow(date);
      timer = window.setTimeout(update, 3600000 - (date.getMinutes() * 60000 + date.getSeconds() * 1000 + date.getMilliseconds()));
    }
    update();
    window.addEventListener('focus', update);
    document.addEventListener('resume', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', update);
      document.removeEventListener('resume', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);
  return now;
}

function Celebration({ game, pair }: { game: 'Lanterns' | 'Fireworks'; pair: (typeof neighbours)[number][] }) {
  return (
    <svg viewBox="0 0 230 136" aria-hidden="true">
      {pair.map(({ pet, x, y }, i) => (
        <g key={pet} color={i ? '#9deaff' : '#ffcf69'} style={{ '--launch-x': `${x}px`, '--launch-y': `${y - 12}px`, '--delay': `${i * 0.8}s`, '--target': i ? '162px' : '69px' } as CSSProperties}>
          {game === 'Lanterns' ? (
            <g className="village-lantern" stroke="#6a392a" strokeWidth="1.4">
              <circle r="18" fill="currentColor" opacity=".25" stroke="none" />
              <rect x="-8" y="-10" width="16" height="19" rx="6" fill="currentColor" />
              <path fill="#fffbd8" d="M0-8Q-7 0 0 8 7 0 0-8Z" />
              <path fill="#ef6744" d="M-5-12H5v3H-5zm0 20H5v3H-5zM0 11l-2 5h4Z" />
            </g>
          ) : (
            <>
              <g className="village-rocket">
                <circle r="3" fill="#fff8be" />
                <path stroke="currentColor" strokeWidth="2" d="M0 4v9" />
              </g>
              <g className="village-burst" strokeLinecap="round">
                <circle r="24" stroke="currentColor" strokeDasharray="1 6.54" fill="none" strokeWidth="3" />
                <path stroke="currentColor" strokeWidth="3" d="M0-19v11M0 8v11M-19 0h11M8 0h11M-14-14l8 8M6 6l8 8M-14 14l8-8M6-6l8-8" />
                <path fill="#fffce5" d="M0-11 3-3 11 0 3 3 0 11-3 3-11 0-3-3Z" />
              </g>
            </>
          )}
        </g>
      ))}
    </svg>
  );
}

type Subview = 'Friends' | 'Weather';

export function Village({ crew, visit, subview, navigate }: { crew: Crew; visit: (pet: Pet) => void; subview?: Subview; navigate: (subview?: Subview) => void }) {
  const [selected, choose] = useState(crew.favourite);
  const [partner, pairWith] = useState<Pet>(crew.favourite === 'orange' ? 'mint' : 'orange');
  const [game, play] = useState<Game>('Hello');
  const climate = villageClimate(useLocalHour(), crew.weather, crew.rain);
  if (subview === 'Friends')
    return (
      <Friends
        crew={crew}
        play={(a, b, activity) => {
          if (bond(crew, a, b).level <= friendshipGames.indexOf(activity)) return;
          choose(a);
          pairWith(b);
          play(activity);
          navigate();
        }}
      />
    );
  if (subview === 'Weather')
    return (
      <div className="village-weather">
        <div className="village" data-phase={climate.phase}>
          <Green climate={climate} />
        </div>
        <strong>
          {climate.season} · {climate.phase} (local) · {climate.weather}
        </strong>
        <label>
          Simulated weather
          <select aria-label="Simulated weather" value={crew.weather} onChange={event => crew.change({ weather: event.target.value as Weather })}>
            {weatherOptions.map(option => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
        <p>Auto follows local time. Rainy day is {crew.rain ? 'on' : 'off'} and only affects Auto.</p>
      </div>
    );
  const name = crew.names[selected];
  const { level, points } = bond(crew, selected, partner);
  const pair = [selected, partner].map(id => neighbours.find(({ pet }) => pet === id)!);
  const order = game === 'Hello' ? neighbours : [...pair, ...neighbours.filter(resident => !pair.includes(resident))];
  const leader = order.indexOf(pair[0]!);
  const beat = game === 'Hello' ? 2.4 : game === 'Picnic' ? 1.5 : game === 'Ball' ? 0.92 : 0.72;
  const launch = game === 'Lanterns' || game === 'Fireworks';
  return (
    <>
      <div className="village" data-game={game} data-phase={climate.phase} style={{ '--beat': `${beat}s` } as CSSProperties}>
        <Green climate={climate} />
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
        {game === 'Parade' && (
          <svg viewBox="0 0 230 136" aria-hidden="true">
            <path fill="none" stroke="#fff2ac" strokeWidth="2" strokeDasharray="3 4" d="M15 14Q115 50 215 14" />
            <path fill="#f45c68" d="M44 22l16 4-11 13zm63 10h16l-8 15zm63-6 16-4-5 17z" />
            <path fill="#ffd453" d="M75 29l16 2-10 14zm64 2 16-2-6 16z" />
          </svg>
        )}
        {neighbours.map(resident => {
          const { pet, x, y } = resident;
          const turn = (order.indexOf(resident) - leader + neighbours.length) % neighbours.length;
          return (
            <button
              type="button"
              key={pet}
              title={crew.names[pet]}
              aria-label={crew.names[pet]}
              aria-pressed={pet === selected}
              data-partner={pet === partner}
              style={{ left: `${(100 * x) / 230}%`, top: `${(100 * y) / 136}%`, '--crew-color': colors[pet], '--rank': turn } as CSSProperties}
              onClick={() => {
                if (pet === partner) pairWith(selected);
                choose(pet);
                play('Hello');
              }}
            >
              <span key={`${selected}-${partner}-${game}`} style={{ animationDelay: `${turn * beat}s` }}>
                {game === 'Parade' && (
                  <svg className="village-flag" viewBox="0 0 18 22" aria-hidden="true">
                    <path stroke="#4b302c" fill="var(--crew-color)" d="M2 22V1l15 5L2 11" />
                  </svg>
                )}
                <Preview pet={pet} outfit={crew.outfits[pet] ?? {}} evolved={crew.evolved.includes(pet)} shiny={crew.shiny.includes(pet)} animate={false} />
              </span>
            </button>
          );
        })}
        {launch ? (
          <Celebration game={game} pair={pair} />
        ) : (
          game !== 'Parade' && (
            <svg key={`${game}-${selected}-${partner}`} viewBox="0 0 230 136" aria-hidden="true" stroke="#432236" strokeWidth="1.5" strokeLinejoin="round">
              {order.map(({ pet, x, y }, i) => {
                const next = order[(i + 1) % neighbours.length]!;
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
          )
        )}
        {(launch || game === 'Parade') && (
          <button type="button" className="village-stop" onClick={() => play('Hello')}>
            Stop {game}
          </button>
        )}
      </div>
      <div className="village-games" role="group" aria-label="Village activities">
        {games.map(activity => (
          <button
            type="button"
            key={activity}
            aria-pressed={game === activity}
            onClick={() => {
              if (game === activity) play('Hello');
              else {
                play(activity);
                if (level < friendshipGames.length) crew.change({ bonds: befriend(crew, selected, partner) });
              }
            }}
          >
            {activity}
          </button>
        ))}
      </div>
      <div className="village-visit">
        <button type="button" title={`Visit ${name} for care`} aria-label={`Visit ${name}`} onClick={() => visit(selected)}>
          Visit <span className="ellipsis">{name}</span>
        </button>
        <span>+</span>
        <select
          aria-label="Partner"
          title={`Partner: ${crew.names[partner]}`}
          value={partner}
          onChange={event => {
            pairWith(event.target.value as Pet);
            play('Hello');
          }}
        >
          {neighbours.map(
            ({ pet }) =>
              pet !== selected && (
                <option key={pet} value={pet}>
                  {crew.names[pet]}
                </option>
              ),
          )}
        </select>
      </div>
      <div className="village-tools">
        <button type="button" onClick={() => navigate('Friends')}>
          Friends
        </button>
        <span role="status" title={`Level ${level} · ${points} games`}>
          {friendshipGoals[level - 1] === points ? `${friendshipGames[level - 1]}!` : `Lv ${level} · ${points}/${friendshipGoals[level]}`}
        </span>
        <button type="button" onClick={() => navigate('Weather')}>
          Weather
        </button>
      </div>
    </>
  );
}
