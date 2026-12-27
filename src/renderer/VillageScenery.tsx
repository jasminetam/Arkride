import { useId } from 'react';
import type { Climate } from './villageScenery.ts';
import './villageScenery.css';

const light = {
  Dawn: { zenith: '#a096dd', horizon: '#ffd49c', shade: '#d76a88', opacity: 0.16 },
  Day: { zenith: '#62bce7', horizon: '#d6f8ef', shade: '#ffffff', opacity: 0 },
  Dusk: { zenith: '#994c91', horizon: '#ffab60', shade: '#932e53', opacity: 0.33 },
  Night: { zenith: '#191c46', horizon: '#6261a9', shade: '#101947', opacity: 0.58 },
};
const landscape = {
  Spring: { hills: '#6cad85', grass: '#a5d980', leaves: '#ed7fa0', tips: '#ffc1cd' },
  Summer: { hills: '#388f77', grass: '#73c67f', leaves: '#3caa66', tips: '#a2df5a' },
  Autumn: { hills: '#b06c54', grass: '#efb562', leaves: '#d34d35', tips: '#ff9a35' },
  Winter: { hills: '#699da9', grass: '#c8e6ef', leaves: '#408489', tips: '#f2ffff' },
};

function Ground({ climate: { phase, season, weather } }: { climate: Climate }) {
  const id = useId();
  const sky = light[phase];
  const land = landscape[season];
  const night = phase === 'Night';
  const snowy = season === 'Winter' || weather === 'Snow';
  return (
    <g>
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor={sky.zenith} />
          <stop offset="1" stopColor={sky.horizon} />
        </linearGradient>
        <g id={`${id}-tree`} strokeLinejoin="round">
          <ellipse cy="1" rx="11" ry="3" fill="#273951" opacity=".23" />
          <path stroke="#54333b" strokeWidth="3" d="M0 1v-14" />
          <path fill={land.leaves} stroke="#533c46" strokeWidth="1.3" d="M0-6Q-15-3-11-15q-2-6 5-8 5-11 13 0 7 2 4 9Q16-4 0-6Z" />
          <path fill={snowy ? '#f5ffff' : land.tips} d="M-11-16q-1-5 6-6 4-11 11 0 6 1 5 6-5 3-9-1-4 6-8 1-3 2-5 0Z" />
          <path stroke={season === 'Summer' ? '#ff664e' : land.tips} strokeWidth="3.5" strokeLinecap="round" d="M-6-11h.1M5-13h.1" />
        </g>
      </defs>
      <path fill={`url(#${id})`} d="M0 0h230v36H0z" />
      {night && <path stroke="#fff2be" strokeWidth="1.8" strokeLinecap="round" d="M9 8h.1M40 5h.1M58 10h.1M94 5h.1M137 9h.1M149 4h.1M167 11h.1M190 6h.1M220 10h.1" />}
      <g transform={`translate(${phase === 'Dusk' ? 155 : 75} ${phase === 'Dawn' || phase === 'Dusk' ? 17 : 11})`} fill="#fff1ad">
        <circle r="13" opacity=".24" />
        {night ? <path d="M0-7A7 7 0 1 0 7 2Q-2 3 0-7Z" /> : <circle r="7" />}
      </g>
      {weather !== 'Clear' && (
        <g className="village-clouds" fill={night ? '#8d88bb' : '#faf7f4'} opacity=".86">
          <path d="M-8 13q1-6 9-6 5-11 15-2 10-1 11 8ZM53 18q1-6 8-6 4-10 14-3 8-1 10 9ZM131 14q1-7 10-7 7-12 17 0 10 0 11 7ZM207 16q0-5 6-6 6-11 16-3 9-1 10 9Z" />
        </g>
      )}
      <path fill={land.hills} d="M0 19Q30 8 60 27q39-20 74-3 36-16 68 3l28-12v121H0Z" />
      <path fill={land.grass} d="M0 43q55 18 96-2t79 2q32 11 55-3v96H0Z" />
      <path stroke={snowy ? '#edf9fa' : '#f6d599'} strokeWidth="14" strokeLinejoin="round" fill="none" d="M37 42Q45 82 115 82T193 42M23 106Q115 58 207 106M115 35V136" />
      <path stroke="#ba815d" opacity=".55" strokeWidth="3" strokeLinecap="round" strokeDasharray="4 9" fill="none" d="M39 47Q50 82 115 82T191 47M22 107Q115 59 208 107M115 42V136" />
      <use href={`#${id}-tree`} x="75" y="49" />
      <use href={`#${id}-tree`} x="155" y="49" />
      <use href={`#${id}-tree`} x="3" y="64" />
      <use href={`#${id}-tree`} x="227" y="64" />
      <path fill={land.hills} d="M0 119q7-12 15-3 14-5 16 9 9-3 16 11H0ZM230 120q-9-12-18-3-11-5-16 8-10-2-13 11h47Z" />
      <path fill="none" stroke={land.hills} strokeWidth="2" strokeLinecap="round" d="m6 77 2 3 2-4m60-14 2 3 3-5m83 5 2 3 2-4m54 13 2 3 3-5M93 114l3 4 2-3m31 10 3 4 3-5" />
      <path fill={sky.shade} opacity={sky.opacity} d="M0 17q30-5 60 10 39-20 74-3 36-16 68 3l28-12v121H0Z" />
      {weather !== 'Clear' && <path fill="#35456b" opacity={weather === 'Rain' ? '.29' : '.14'} d="M0 0h230v136H0z" />}
      {phase !== 'Day' && (
        <g fill="none" strokeLinecap="round">
          <path stroke="#423345" d="M44 14Q72 32 101 12M129 12q29 20 57 2" />
          <path stroke="#ffe394" strokeWidth="4" strokeDasharray=".1 10" d="M49 17Q72 32 101 12M135 16q24 16 51-2" />
        </g>
      )}
    </g>
  );
}

const ornaments = {
  Spring: (
    <>
      <path fill="#69bc60" d="M0 0Q-10-2-9-8l8 4v-8h2v8l8-5Q10-1 0 0Z" />
      <path fill="#ff95af" d="M-6-16l4 3 2-5 2 5 4-3Q6-7 0-7t-6-9Z" />
    </>
  ),
  Summer: (
    <>
      <path stroke="#365c48" strokeWidth="2" d="M0 0v-10m0 8 6-4" />
      <path fill="#ffda54" d="M0-19q4-1 4 4 6-2 3 4 4 4-2 5-1 5-5 1-4 4-5-1-6-1-2-5-3-6 3-4 0-5 4-4Z" />
      <circle cy="-11" r="3.5" fill="#924830" />
    </>
  ),
  Autumn: (
    <>
      <path stroke="#749847" strokeWidth="3" d="M0-9q-1-6 4-6" />
      <path fill="#fc8a30" d="M0-11C12-15 12 3 0 0-12 3-12-15 0-11Z" />
      <ellipse cy="-5.5" rx="3.5" ry="6" fill="#ffc150" />
    </>
  ),
  Winter: (
    <>
      <circle cy="-5" r="6" fill="#fff" />
      <circle cy="-14" r="5" fill="#fff" />
      <path stroke="#df4056" strokeWidth="3" d="M-5-10H5l2 5" />
      <path strokeWidth="2" strokeLinecap="round" d="M-1-15h.1M3-15h.1" />
      <path fill="#fa9629" stroke="none" d="M1-14l7 1-7 1z" />
    </>
  ),
};

export function VillageScenery({ climate, layer }: { climate: Climate; layer: 'ground' | 'sky' }) {
  if (layer === 'ground') return <Ground climate={climate} />;
  const rain = climate.weather === 'Rain';
  return (
    <g>
      <g stroke="#493248" strokeLinejoin="round" strokeWidth="1.25">
        <g transform="translate(15 132)">{ornaments[climate.season]}</g>
        <g transform="translate(215 132) scale(-.8 .8)">{ornaments[climate.season]}</g>
      </g>
      {(rain || climate.weather === 'Snow') && (
        <g fill="none" stroke="#f4fcff" strokeLinecap="round" strokeWidth={rain ? 1.4 : 3} className={rain ? 'village-drizzle' : 'village-flurry'}>
          <path
            d={
              rain
                ? 'M10 5l-2 6M57 8l-2 6M91 4l-2 6M151 13l-2 6M187 5l-2 6M224 17l-2 6M65 40l-2 6M140 32l-2 6M13 63l-2 6M88 63l-2 6M152 72l-2 6M224 59l-2 6M35 101l-2 6M102 95l-2 6M131 119l-2 6M199 105l-2 6'
                : 'M10 5h.1M57 8h.1M91 4h.1M151 13h.1M187 5h.1M224 17h.1M65 40h.1M140 32h.1M13 63h.1M88 63h.1M152 72h.1M224 59h.1M35 101h.1M102 95h.1M131 119h.1M199 105h.1'
            }
          />
        </g>
      )}
    </g>
  );
}
