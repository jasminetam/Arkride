import type { Pose, Variant } from './companionVariants.ts';

export const move = (x: number, y: number) => `translate(${x}px, ${y}px)`;
export const turn = (deg: number) => `rotate(${deg}deg)`;
export const size = (x: number, y = x) => `scale(${x}, ${y})`;
export const ball = (x: number, y: number): Pose => [move(x, y), 1];
export const HIDDEN: Pose = ['', 0];

// The lead's hands travel with the body. A raised hand cues the teammate on that side.
function lead(body: string, gaze: string, handL: string, handR: string) {
  return { body, gaze, handL, handR };
}

const captain = {
  ready: lead('', '', move(6, 4), move(-6, 4)),
  crouch: lead(size(1.08, 0.88), move(0, 5), move(8, 12), move(-8, 12)),
  jump: lead(move(0, -22), move(0, -6), move(-8, -18), move(8, -18)),
  reach: lead(move(0, -6), move(0, -7), move(12, -52), move(-12, -52)),
  spread: lead(size(1.04, 0.97), move(0, -2), move(-16, -10), move(16, -10)),
  gather: lead(move(0, -3), move(0, 6), move(32, 9), move(-32, 9)),
  left: lead(turn(-7), move(-8, 0), move(-8, -8), move(-12, 8)),
  right: lead(turn(7), move(8, 0), move(12, 8), move(8, -8)),
  lobL: lead(turn(-5), move(-6, -6), move(-4, -40), move(-8, 4)),
  lobR: lead(turn(5), move(6, -6), move(8, 4), move(4, -40)),
  scoopL: lead(move(-6, 2), move(-7, 5), move(-6, 16), move(-14, 8)),
  scoopR: lead(move(6, 2), move(7, 5), move(14, 8), move(6, 16)),
};

// X is inward for either teammate. The inner hand can signal independently of the hop.
const partner = {
  wait: [0, 0, 0],
  meet: [12, 0, -6],
  clap: [8, -6, -18],
  duck: [-3, 14, 6],
  back: [-15, 0, -4],
  lift: [0, -26, -12],
  peak: [4, -60, -4],
  wing: [-14, -42, -14],
  dive: [14, -32, 8],
  wave: [0, 0, -22],
} as const;

// Frequent hand-off points, relative to the balls' shared resting position.
export const palmL = ball(-56, 0);
export const palmR = ball(56, 0);
export const highL = ball(-52, -36);
export const highR = ball(52, -36);
export const topL = ball(-62, -62);
export const topR = ball(62, -62);
export const sky = ball(0, -80);
export const lowL = ball(-54, 22);
export const lowR = ball(54, 22);
export const basket = ball(0, 28);

export type Beat = [lead: keyof typeof captain, left: keyof typeof partner, right: keyof typeof partner, first?: Pose, second?: Pose, third?: Pose];

/** One row per beat, so catches, glances and hand-offs stay on the same frame. */
export function team(name: string, beats: Beat[]): Variant {
  const tracks: Variant['tracks'] = {};
  for (const part of ['body', 'gaze', 'handL', 'handR'] as const) tracks[part] = beats.map(([cue]) => captain[cue][part]);
  for (const side of ['L', 'R'] as const) {
    const index = side === 'L' ? 1 : 2;
    const inward = side === 'L' ? 1 : -1;
    tracks[`mate${side}`] = beats.map(beat => {
      const [x, y] = partner[beat[index]];
      return move(inward * x, y);
    });
    tracks[`mateHand${side}`] = beats.map(beat => move(0, partner[beat[index]][2]));
  }
  for (const index of [3, 4, 5] as const) {
    if (beats.some(beat => beat[index])) tracks[`ball${index - 2}`] = beats.map(beat => beat[index] ?? HIDDEN);
  }
  return { name, seconds: (beats.length + 1) * 0.46, tracks };
}
