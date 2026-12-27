import type { Gear } from './companionCrew.ts';

export function FestivalArt({ item }: { item: Gear }) {
  switch (item) {
    case 'Bat cloak':
      return (
        <g stroke="#dbafff" fill="#372451">
          <path d="M130 110Q100 87 78 85q10 19-9 39 21-13 29 9 13-17 23 1l9-13 9 13q10-18 23-1 8-22 29-9-19-20-9-39-22 2-52 25Z" />
          <path stroke="#9d69dc" fill="none" d="M98 132q3-18 14-26m50 26q-3-18-14-26" />
          <path fill="#703c99" d="M95 92q35 31 70 0l-11 22-24 9-24-9Z" />
          <path fill="#ff962d" stroke="#ffdb81" d="m130 106 8 9-8 10-8-10Z" />
        </g>
      );
    case 'Pumpkin hat':
      return (
        <g stroke="#ffda8a" fill="#ef661d">
          <path stroke="#c4ef87" fill="#398259" d="M127 40q2-14 14-16l3 6q-9 1-10 12-17-1-22-13 13-2 15 11Z" />
          <path d="M116 39q14-8 28 0c22-4 29 34 6 32q-20 5-40 0c-23 2-16-36 6-32Z" />
          <ellipse cx="130" cy="54" rx="19" ry="18" fill="#ff9326" stroke="#cf5119" />
          <path fill="#401d39" stroke="none" d="m111 55 7-10 7 11Zm24 1 7-11 7 10Zm-19 3 10 2v4h6v-4l12-2q-13 21-28 0Z" />
        </g>
      );
    case 'Holly coat':
      return (
        <g fill="#c22b47" stroke="#fff6dc">
          <path d="M99 101q31 14 62 0l9 26q-40 13-80 0Z" />
          <path strokeWidth="5" d="M130 113v18m-39-6q39 12 78 0" fill="none" />
          <path fill="#087360" stroke="#8ff2a8" d="M130 114q-9-13-19-8l-13-8 1 13-6 5q11-1 14 7 9-7 23-4 14-3 23 4 3-8 14-7l-6-5 1-13-13 8q-10-5-19 8Z" />
          <g fill="#ec3240" stroke="#ffd578">
            <circle cx="125" cy="113" r="5" />
            <circle cx="135" cy="113" r="5" />
            <circle cx="130" cy="120" r="5" />
          </g>
        </g>
      );
    case 'Santa hat':
      return (
        <g fill="#fff7e4" stroke="#ffded4">
          <path fill="#e12d47" d="M100 63Q120 3 158 32q14 9 14 27l-20-13 6 17Z" />
          <path fill="#a8123a" stroke="none" d="m152 46 3 14-13-3 4-16Z" />
          <circle cx="171" cy="57" r="10" />
          <path d="M100 59q30-11 60 0 8 13-4 14-26-8-52 0-12-1-4-14Z" />
        </g>
      );
    case 'Brocade robe':
      return (
        <g stroke="#ffd169" fill="#ac153a">
          <path d="M100 101q30 17 60 0l14 24-21 6-3-8-1 12h-38l-1-12-3 8-21-6Z" />
          <path fill="#ef3836" d="M100 96q30 25 60 0l-4 12-42 26-4-8 12-9-17-10Z" />
          <path fill="none" d="m90 120 18 6m44 0 18-6m-42-6 6 4m-17 5 5 6m14-4h9m-9 5h9" />
          <circle cx="130" cy="115" r="5" fill="#21b79b" />
        </g>
      );
    case 'Red lantern':
      return (
        <g fill="#ec332e" stroke="#ffdb78">
          <path fill="none" d="m174 102 14-26 5 13m-5-13-6 13" />
          <path strokeWidth="4" d="M188 113v16m-4-7-1 10m9-10 1 10" />
          <rect x="180" y="86" width="16" height="31" rx="3" fill="#a31532" />
          <rect x="173" y="90" width="30" height="23" rx="11" />
          <ellipse cx="188" cy="101.5" rx="8" ry="11.5" fill="#ff6832" />
          <path fill="#ffe58a" d="m188 96 4 6-4 5-4-5Z" />
        </g>
      );
    default:
      return null;
  }
}
