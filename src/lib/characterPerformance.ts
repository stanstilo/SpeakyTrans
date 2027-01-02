import { LANDMARK_COUNT, LOWER_LIP, UPPER_LIP, steadyCenter, type CharacterPose, type Landmarks } from "./characterMotion";
import { MOUTH_RATE, type MouthTrack } from "./lipSync";

/**
 * Lets a character speak from the sound alone. The lips follow the voice; blinks, glances, nods and breathing are made up
 * the way people move while talking, so nobody has to be filmed facing the camera.
 */

const BROWS = [[46, 53, 52, 65, 55, 70, 63, 105, 66, 107], [276, 283, 282, 295, 285, 300, 293, 334, 296, 336]];
const smoothstep = (value: number) => {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
};

/** The same character always moves the same way in the same video. */
function seededRandom(text: string) {
  let state = 2166136261;
  for (const letter of text) state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  return () => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 0x9e3779b9 | 0;
    const mixed = Math.imul(state ^ (state >>> 13), 3266489917);
    return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
  };
}

/** Slow wandering between -1 and 1 that never repeats in an obvious way. */
function wander(random: () => number, period: number) {
  const waves = [1, 1.7, 2.9].map((speed, index) => ({ speed: speed / period * 2 * Math.PI, shift: random() * 7, size: [0.55, 0.3, 0.15][index] }));
  return (time: number) => waves.reduce((sum, wave) => sum + Math.sin(time * wave.speed + wave.shift) * wave.size, 0);
}

/** How each landmark moves when the jaw drops, the lips spread and the brows rise, in portrait pixels. */
function buildShapes(portrait: Landmarks) {
  const x = (index: number) => portrait[index * 3];
  const y = (index: number) => portrait[index * 3 + 1];
  const faceHeight = Math.hypot(x(152) - x(10), y(152) - y(10));
  const left = x(UPPER_LIP[0]);
  const right = x(UPPER_LIP[UPPER_LIP.length - 1]);
  const middle = (left + right) / 2;
  const half = Math.max(1, (right - left) / 2);
  /** The height of the line between the lips, which curves in a smile. */
  const seam = (at: number) => {
    for (let index = 1; index < UPPER_LIP.length; index += 1) {
      const end = (x(UPPER_LIP[index]) + x(LOWER_LIP[index])) / 2;
      if (at > end && index < UPPER_LIP.length - 1) continue;
      const start = (x(UPPER_LIP[index - 1]) + x(LOWER_LIP[index - 1])) / 2;
      const mix = Math.min(1, Math.max(0, (at - start) / Math.max(0.001, end - start)));
      const level = (position: number) => (y(UPPER_LIP[position]) + y(LOWER_LIP[position])) / 2;
      return level(index - 1) + (level(index) - level(index - 1)) * mix;
    }
    return y(UPPER_LIP[0]);
  };
  const upperLip = new Set(UPPER_LIP.slice(1, -1));
  const lowerLip = new Set(LOWER_LIP.slice(1, -1));
  const corners = new Set([UPPER_LIP[0], UPPER_LIP[UPPER_LIP.length - 1]]);
  const jaw = new Float32Array(LANDMARK_COUNT * 3);
  const spread = new Float32Array(LANDMARK_COUNT * 3);
  const brow = new Float32Array(LANDMARK_COUNT * 3);
  const nose = y(2);
  const chin = y(152);
  for (let index = 0; index < LANDMARK_COUNT; index += 1) {
    const across = (x(index) - middle) / half;
    const line = seam(x(index));
    const below = lowerLip.has(index) || (!upperLip.has(index) && y(index) > line);
    const arch = Math.sqrt(Math.max(0, 1 - across * across));
    if (y(index) > nose) {
      if (corners.has(index)) {
        jaw[index * 3 + 1] = faceHeight * 0.022;
      } else if (below) {
        // Next to the lips the movement follows the curve of the mouth; further down the whole chin moves together.
        const depth = smoothstep((y(index) - line) / Math.max(1, (chin - line) * 0.55));
        const chinShare = Math.exp(-((across / 1.9) ** 4));
        jaw[index * 3 + 1] = faceHeight * 0.072 * (arch * (1 - depth) + chinShare * depth * 0.85 + 0.2 * (1 - depth) * Math.exp(-(across ** 2)));
      } else {
        const near = 1 - smoothstep((line - y(index)) / Math.max(1, line - nose));
        jaw[index * 3 + 1] = -faceHeight * 0.012 * arch * near;
      }
    }
    const nearMouth = Math.exp(-(((y(index) - line) / (faceHeight * 0.1)) ** 2)) * Math.exp(-((Math.max(0, Math.abs(across) - 1) / 0.6) ** 2));
    spread[index * 3] = Math.max(-1, Math.min(1, across)) * half * nearMouth;
    spread[index * 3 + 2] = (1 - Math.min(1, Math.abs(across))) * faceHeight * 0.02 * nearMouth;
  }
  BROWS.forEach((side) => side.forEach((index) => { brow[index * 3 + 1] = -faceHeight * 0.022; }));
  return { jaw, spread, brow };
}

type Blink = { at: number; length: number };

function planBlinks(random: () => number, mouth: MouthTrack, duration: number): Blink[] {
  const blinks: Blink[] = [];
  let at = 0.8 + random() * 1.5;
  while (at < duration) {
    // People mostly blink where they pause, so wait a moment for one.
    let best = at;
    for (let later = 0; later < 0.7; later += 0.05) {
      if ((mouth.open[Math.round((at + later) * MOUTH_RATE)] ?? 0) < 0.06) {
        best = at + later;
        break;
      }
    }
    blinks.push({ at: best, length: 0.2 + random() * 0.08 });
    if (random() < 0.12) blinks.push({ at: best + 0.34, length: 0.19 });
    at = best + 2 + random() * 3.6;
  }
  return blinks;
}

function blinkAt({ at, length }: Blink, time: number) {
  const part = (time - at) / length;
  if (part <= 0 || part >= 1) return 0;
  // Lids fall faster than they rise.
  return part < 0.35 ? smoothstep(part / 0.35) : part < 0.48 ? 1 : 1 - smoothstep((part - 0.48) / 0.52);
}

export type Stance = { x: number; y: number; scale: number };

/** Returns the character's pose at any moment of the recording. */
export function performSpeech(portrait: Landmarks, mouth: MouthTrack, duration: number, stance: Stance, seed: string) {
  const random = seededRandom(seed);
  const shapes = buildShapes(portrait);
  const faceHeight = Math.hypot(portrait[152 * 3] - portrait[10 * 3], portrait[152 * 3 + 1] - portrait[10 * 3 + 1]) * stance.scale;
  const blinks = planBlinks(random, mouth, duration);
  const turn = wander(random, 5.3);
  const tilt = wander(random, 6.9);
  const nod = wander(random, 4.1);
  const sway = wander(random, 8.3);
  const glances: { at: number; x: number; y: number }[] = [{ at: 0, x: 0, y: 0 }];
  for (let at = 1.5 + random() * 2; at < duration; at += 0.5 + random() * 2.5) {
    // Mostly at the viewer, with short looks to the side.
    const away = glances[glances.length - 1].x === 0 && random() < 0.45;
    glances.push({ at, x: away ? (random() < 0.5 ? -1 : 1) * (0.25 + random() * 0.3) : 0, y: away ? random() * 0.3 - 0.1 : 0 });
  }
  /** Movement grows while speaking and calms down in pauses. */
  const energy = new Float32Array(mouth.open.length);
  for (let index = 0, level = 0; index < energy.length; index += 1) {
    const talking = mouth.open[index] > 0.08 ? 1 : 0;
    level += (talking - level) * (talking ? 0.03 : 0.012);
    energy[index] = level;
  }
  const sample = (track: Float32Array, time: number) => {
    const at = Math.max(0, Math.min(track.length - 1, time * MOUTH_RATE));
    const low = Math.floor(at);
    return track[low] + ((track[low + 1] ?? track[low]) - track[low]) * (at - low);
  };

  return (time: number): { pose: CharacterPose; body: { x: number; y: number } } => {
    // Lips get into position just before the sound comes out.
    const open = sample(mouth.open, time + 0.02);
    const wide = sample(mouth.wide, time + 0.03);
    const stress = sample(mouth.stress, time);
    const lively = 0.35 + 0.65 * sample(energy, time);
    const drop = Math.min(1, open * 1.05) * (wide < 0 ? 1 + wide * 0.25 : 1);
    const stretch = wide > 0 ? wide * 0.1 : wide * 0.24;
    const expression = new Float32Array(LANDMARK_COUNT * 3);
    for (let index = 0; index < expression.length; index += 1) {
      expression[index] = shapes.jaw[index] * drop + shapes.spread[index] * stretch + shapes.brow[index] * stress * 0.7;
    }
    const blink = Math.min(1, blinks.reduce((most, item) => Math.max(most, blinkAt(item, time)), 0));
    let glance = glances[0];
    let before = glances[0];
    for (const item of glances) {
      if (item.at > time) break;
      before = glance;
      glance = item;
    }
    const moved = smoothstep((time - glance.at) / 0.07);
    const gaze: [number, number] = [before.x + (glance.x - before.x) * moved, before.y + (glance.y - before.y) * moved];
    const breath = Math.sin(time * 2 * Math.PI / 3.8);
    const body = { x: stance.x + sway(time) * faceHeight * 0.022 * lively, y: stance.y + breath * faceHeight * 0.006 };
    const pose: CharacterPose = {
      time,
      x: body.x + turn(time) * faceHeight * 0.025 * lively,
      y: body.y + (stress * 0.016 + nod(time) * 0.006) * faceHeight * lively,
      scale: stance.scale,
      // The head follows the eyes a little, and dips on stressed words.
      yaw: turn(time + 0.1) * 0.11 * lively + gaze[0] * 0.03,
      pitch: nod(time) * 0.035 * lively + stress * 0.055 * lively,
      roll: tilt(time) * 0.05 * lively,
      expression, blink: [blink, blink], gaze, mouth: null,
    };
    return { pose, body };
  };
}

/** Where the character stands: in the place of the person, or as a presenter in the corner when nobody is in the video. */
export function chooseStance(
  portrait: Landmarks, picture: { width: number; height: number; headTop: number }, frame: { width: number; height: number },
  person: { x: number; top: number } | null,
  /** Width divided by height of the finished video, which may cut off the sides of this one. */
  shape = frame.width / frame.height,
): Stance {
  const center = steadyCenter(portrait);
  const shown = Math.min(frame.width, frame.height * shape);
  const visible = picture.height - picture.headTop;
  const widest = person ? frame.width * 1.25 : shown * (shown > frame.height ? 0.62 : 0.85);
  const top = person ? Math.min(0.42, Math.max(0.07, person.top)) : shown > frame.height ? 0.3 : 0.48;
  const scale = Math.min(frame.height * (1 - top) / visible, widest / picture.width);
  const half = picture.width * scale / 2;
  const middle = person ? person.x * frame.width : (frame.width + shown) / 2 - half * 0.92;
  // Standing so far to the side that the face leaves the picture helps nobody.
  const room = Math.min(frame.width / 2, half * 0.62);
  const x = Math.min(frame.width - room, Math.max(room, middle));
  return { x: x + (center[0] - picture.width / 2) * scale, y: frame.height * 1.012 - (picture.height - center[1]) * scale, scale };
}
