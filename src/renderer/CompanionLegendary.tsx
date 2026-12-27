import type { Gear } from './companionCrew.ts';
import './companionLegendary.css';

function Wing() {
  return (
    <g className="phoenix-wing" stroke="#ffb74b" fill="#cf3540">
      <path d="M105 109C94 83 74 93 65 62Q56 78 71 94l-8-2q6 15 21 17l-9 3q12 11 30 4z" />
      <path fill="#ff842a" d="M103 111Q85 108 74 83q8 9 17 11l-4-9q13 9 16 26z" />
      <path fill="#fff6a8" stroke="none" d="M104 112q-14-3-18-12 8 5 10 4l-3-8q9 6 11 16z" />
    </g>
  );
}

function Phoenix() {
  return (
    <g fill="#ffcd55" stroke="#ffe997">
      <Wing />
      <g transform="translate(260) scale(-1 1)">
        <Wing />
      </g>
      <path fill="#c92e36" d="M97 99q33 22 66 0-5 15-20 17l6 7-19-3-19 3 6-7q-15-2-20-17z" />
      <path d="M130 129q-17-8-8-19l3 6q6-7 4-13 10 5 7 13l4-5q4 13-10 18z" />
      <path className="phoenix-ember" d="M73 61q-6-3 0-10 5 8 0 10zm111 13q-6-3 0-10 5 8 0 10z" />
      <path className="phoenix-ember" d="M84 76q-6-3 0-10 5 8 0 10zm106-16q-6-3 0-10 5 8 0 10z" />
    </g>
  );
}

function Aurora() {
  return (
    <g fill="#423a9b" stroke="#8df9f4">
      <g className="aurora-ribbon">
        <path d="M103 107C83 105 88 55 62 70Q74 74 65 110q17-8 32 10zm54 0c20-2 15-52 41-37q-12 4-3 40-17-8-32 10z" />
        <path fill="none" stroke="#bcadff" strokeWidth="4" d="M71 76q12 5 11 30m107-30q-12 5-11 30" />
      </g>
      <path className="aurora-ribbon" fill="#28c6ad" d="M105 111Q83 117 76 85q-1 20-14 38 11-9 29 0l14-5zm50 0q22 6 29-26 1 20 14 38-11-9-29 0l-14-5z" />
      <path d="M97 99q33 22 66 0l-4 20q-9-4-29 12-20-16-29-12z" />
      <path stroke="white" d="M130 107v18m-8-13 16 9m0-9-16 9" />
      <g fill="white" stroke="none">
        <path className="aurora-snow" d="M73 41l2 5 5 2-5 2-2 5-2-5-5-2 5-2zm110 20 2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
        <circle className="aurora-snow" cx="188" cy="45" r="3" />
        <circle className="aurora-snow" cx="85" cy="65" r="3" />
      </g>
    </g>
  );
}

function Forge() {
  return (
    <g fill="#293266" stroke="#ffcb6a">
      <path d="M97 96l-12-5 4 16 15 3-13 3 7 10 19-4q13 14 26 0l19 4 7-10-13-3 15-3 4-16-12 5q-33 27-66 0z" />
      <path stroke="#9bdfff" d="M98 102l16 11m48-11-16 11" />
      <g className="forge-gear" fill="#ffce61" stroke="#fff1a9">
        <path strokeWidth="5" d="M130 105v24m-12-12h24m-20-8 16 16m0-16-16 16" />
        <circle cx="130" cy="117" r="9" />
        <path fill="#6251c1" stroke="none" d="M130 109l3 7 5 1-5 2-3 6-3-6-5-2 5-1z" />
      </g>
      <g transform="translate(130 42) rotate(-8)">
        <ellipse rx="56" ry="12" fill="none" stroke="#a5adff" />
        <g transform="scale(1 .214)">
          <g className="forge-orbit" fill="#fff4ad">
            <g transform="translate(-56)">
              <g className="forge-star">
                <path transform="scale(1 4.67)" d="M0-9l3 6 6 3-6 3-3 6-3-6-6-3 6-3z" />
              </g>
            </g>
            <g transform="translate(56)">
              <g className="forge-star">
                <path transform="scale(1 4.67)" d="M0-7l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" />
              </g>
            </g>
          </g>
        </g>
      </g>
    </g>
  );
}

export function LegendaryArt({ item, animate }: { item: Gear; animate: boolean }) {
  return (
    <g className={animate ? 'legendary-idle' : undefined}>
      {item === 'Phoenix mantle' && <Phoenix />}
      {item === 'Aurora veil' && <Aurora />}
      {item === 'Star forge' && <Forge />}
    </g>
  );
}
