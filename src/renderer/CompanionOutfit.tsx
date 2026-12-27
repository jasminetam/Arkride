import type { Gear, Outfit } from './companionCrew.ts';
import { FestivalArt } from './CompanionFestival.tsx';
import { LegendaryArt } from './CompanionLegendary.tsx';

function Garment({ item, costume, animate = false }: { item: Gear; costume?: Gear | undefined; animate?: boolean }) {
  switch (item) {
    case 'Bat cloak':
    case 'Pumpkin hat':
    case 'Holly coat':
    case 'Santa hat':
    case 'Brocade robe':
    case 'Red lantern':
      return <FestivalArt item={item} />;
    case 'Phoenix mantle':
    case 'Aurora veil':
    case 'Star forge':
      return <LegendaryArt item={item} animate={animate} />;
    case 'Star cape':
      return (
        <g stroke="#bea7ff" fill="#48349c">
          <path d="M98 99q-2 17-19 31l17-2 11 7 10-27zm64 0q2 17 19 31l-17-2-11 7-10-27z" />
          <path d="M98 99q32 19 64 0l-8 16-24 6-24-6z" />
          <path stroke="#fff1ad" fill="#ffbc32" d="M130 105l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z" />
          <path stroke="#fff1ad" d="M98 114v8m-4-4h8m60-4v8m-4-4h8" />
        </g>
      );
    case 'Garden cloak':
      return (
        <g stroke="#a4ef95" fill="#196653">
          <path d="M101 98q-19 8-21 32 12-1 21-9l-1 11q17-3 30-21-21-4-29-13zm58 0q19 8 21 32-12-1-21-9l1 11q-17-3-30-21 21-4 29-13z" />
          <path fill="#4aab59" d="M130 111q-4 22-24 20 1-17 24-20 4 22 24 20-1-17-24-20z" />
          <path d="M88 120l12-12m72 12-12-12" />
          <circle cx="130" cy="112" r="5" fill="#fc655c" stroke="#ffcf96" />
        </g>
      );
    case 'Bee suit':
      return (
        <g stroke="#fff2ac" fill="#42253b">
          <path fill="#b7f5ff" stroke="#ebfeff" d="M101 105C72 96 74 71 87 76Q99 80 101 105C70 123 72 93 101 105M159 105C188 96 186 71 173 76Q161 80 159 105C190 123 188 93 159 105" />
          <path d="M97 100q33 15 66 0-4 27-33 30-29-3-33-30z" />
          <path stroke="#ffca35" strokeWidth="6" d="M104 113q26 11 52 0" fill="none" />
        </g>
      );
    case 'Dragon suit':
      return (
        <g stroke="#90f4e0" fill="#126669">
          <path d="M105 112Q84 82 72 88q13 11 7 31 10-9 19 8zm50 0q21-30 33-24-13 11-7 31-10-9-19 8z" />
          <path d="M82 97l15 21m81-21-15 21M97 99q33 20 66 0l-10 22q-23 17-46 0z" />
          <path fill="#ff9d55" stroke="#ffe1a0" d="M114 108l16 3 16-3-5 17-11 4-11-4zM120 117l10 3 10-3M107 69Q93 63 89 45q10 12 26 13zm46 0q14-6 18-24-10 12-26 13z" />
        </g>
      );
    case 'Moon suit':
      return (
        <g fill="#67749e" stroke="#e7f5ff">
          <path d="M94 84h-7v19h9m70-19h7v19h-9" />
          <circle cx="130" cy="94" r="37" fill="none" strokeWidth="4" />
          <path d="M98 103q32 13 64 0l-9 21q-23 13-46 0z" />
          <path fill="#fff191" stroke="#fff191" d="M133 111a8 8 0 1 0 6 12q-12 1-6-12z" />
          <path stroke="#9cffff" d="M109 115h6m30 0h6" />
        </g>
      );
    case 'Royal robe':
      return (
        <g stroke="#ffcd67" fill="#ad2452">
          <path d="M97 100q-2 18-14 33l25-4 22-14 22 14 25 4q-12-15-14-33z" />
          <path fill="#fffaea" d="M96 97q34 22 68 0 2 11-5 11-1 8-10 7-4 7-19 3-15 4-19-3-9 1-10-7-7 0-5-11z" />
          <path fill="#50dfed" strokeWidth="3" d="M130 106l8 9-8 9-8-9z" />
          <path stroke="#492244" strokeWidth="3" d="M107 106l1 2m10 2v2m35-6-1 2m-10 2v2" />
        </g>
      );
    case 'Rocket suit':
      return (
        <g stroke="#fff0df" fill="#db443b">
          <path d="M96 94l-15 19v15l22-10zm68 0 15 19v15l-22-10zM110 64l20-25 20 25z" />
          <path d="M87 126l3 12 6-14m77 2-3 12-6-14" fill="#ffab33" />
        </g>
      );
    case 'Bow tie':
      return (
        <g stroke="#ffcca9" fill="#d42c55" transform={costume ? 'translate(45 21) scale(.8) rotate(-15 130 114)' : undefined}>
          <path d="M130 112l-14-7q-7 9 0 18l14-7 14 7q7-9 0-18z" />
          <circle cx="130" cy="114" r="5" fill="#ff8b76" />
        </g>
      );
    case 'Sprout':
      return (
        <g stroke="#c3ff9b" fill="#329856">
          <path d="M130 61V41q-23 2-24-15 18-2 24 15 1-21 23-20-2 20-23 20z" />
        </g>
      );
    case 'Wizard hat':
      return (
        <g stroke="#dbc0ff" fill="#573299">
          <path d="M110 60q10-32 43-36l-13 14 10 22z" />
          <path fill="#ffbf44" stroke="#ffedaa" d="M114 51h32l3 8h-38zM132 35l2 5 5 2-5 1-2 5-2-5-5-1 5-2z" />
          <ellipse cx="130" cy="64" rx="33" ry="7" />
        </g>
      );
    case 'Pilot goggles':
      return (
        <g stroke="#ffd493" fill="#185278" strokeWidth="3">
          <path d="M96 76l15-9h38l15 9" fill="none" />
          <rect x="104" y="57" width="23" height="17" rx="7" />
          <rect x="133" y="57" width="23" height="17" rx="7" />
          <path d="M111 68l5-6m24 6 5-6" stroke="#a2f4ff" />
        </g>
      );
    case 'Flower crown':
      return (
        <g stroke="#fff3cb" fill="#ef658b">
          <path d="M110 67Q99 53 91 62q8 14 19 5m40 0q11-14 19-5-8 14-19 5" stroke="#adf482" fill="#378b65" />
          {[110, 130, 150].map(x => (
            <g key={x} transform={`translate(${x} ${x === 130 ? 56 : 63})`}>
              <path d="M-5-5a5 5 0 0 1 10 0 5 5 0 0 1 0 10 5 5 0 0 1-10 0 5 5 0 0 1 0-10z" />
              <circle r="3" fill="#ffe052" stroke="none" />
            </g>
          ))}
        </g>
      );
    case 'Orbit ring':
      return (
        <g transform="rotate(-13 130 38)" stroke="#8ceeff" fill="none">
          <ellipse cx="130" cy="38" rx="38" ry="9" strokeWidth="3" />
          <circle cx="159" cy="44" r="6" fill="#ffaf55" stroke="#fff1ae" />
        </g>
      );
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
    case 'Bandage':
      return (
        <g transform="rotate(-40 105 79)" stroke="#ffdfb3" fill="#ad6543">
          <rect x="92" y="74" width="26" height="10" rx="5" />
          <path d="M102 79h6m-3-3v6" />
        </g>
      );
  }
}

export function OutfitArt({ outfit, animate }: { outfit: Outfit; animate: boolean }) {
  return (
    <g strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      {outfit.costume && <Garment item={outfit.costume} animate={animate} />}
      {outfit.accessory && <Garment item={outfit.accessory} costume={outfit.costume} />}
    </g>
  );
}
