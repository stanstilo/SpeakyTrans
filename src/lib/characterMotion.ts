/**
 * Turns tracked faces into movement a character can copy.
 *
 * Every tracked face is lined up with the character's own face, which separates head movement (turning, leaning)
 * from expression (lips, brows). Expression is measured against the speaker's resting face, so the character keeps
 * its own features and only borrows the movement.
 */
export const LANDMARK_COUNT = 468;
export const UPPER_LIP = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308];
export const LOWER_LIP = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308];
export const EYES = [
  { upper: [33, 246, 161, 160, 159, 158, 157, 173, 133], lower: [33, 7, 163, 144, 145, 153, 154, 155, 133], fold: [247, 30, 29, 27, 28, 56, 190] },
  { upper: [263, 466, 388, 387, 386, 385, 384, 398, 362], lower: [263, 249, 390, 373, 374, 380, 381, 382, 362], fold: [467, 260, 259, 257, 258, 286, 414] },
] as const;
export const FACE_OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234,
  127, 162, 21, 54, 103, 67, 109,
];
/** Points that barely move when talking, used to follow the head. */
const STEADY = [10, 67, 297, 109, 338, 151, 9, 8, 168, 6, 197, 195, 33, 133, 362, 263, 127, 356, 234, 454, 54, 284];

/** x, y and depth of each landmark in pixels. */
export type Landmarks = Float32Array;
export type FaceReading = {
  time: number;
  points: Landmarks;
  /** How closed each eye is, from 0 to 1, in the order of `EYES`. */
  blink: [number, number];
  /** Where the eyes look, from -1 to 1: right and down are positive. */
  gaze: [number, number];
};

export type CharacterPose = {
  time: number;
  /** Where the middle of the face is in the frame, in pixels. */
  x: number;
  y: number;
  /** Frame pixels per portrait pixel. */
  scale: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** How far each landmark moved from rest, in portrait pixels. */
  expression: Float32Array;
  blink: [number, number];
  gaze: [number, number];
  /** Upper then lower inner lip in the original frame, in pixels. Null when the voice moves the lips, not a speaker. */
  mouth: Float32Array | null;
};

export function steadyCenter(points: Landmarks): [number, number, number] {
  const center: [number, number, number] = [0, 0, 0];
  for (const index of STEADY) for (let axis = 0; axis < 3; axis += 1) center[axis] += points[index * 3 + axis] / STEADY.length;
  return center;
}

type Matrix = number[];

/** Finds the rotation, scale and position that best move `from` onto `to` (Horn's method). */
export function alignFaces(from: Landmarks, to: Landmarks) {
  const a = steadyCenter(from);
  const b = steadyCenter(to);
  const m = new Array<number>(9).fill(0);
  let fromSize = 0;
  let toSize = 0;
  for (const index of STEADY) {
    for (let row = 0; row < 3; row += 1) {
      const p = from[index * 3 + row] - a[row];
      fromSize += p * p;
      toSize += (to[index * 3 + row] - b[row]) ** 2;
      for (let column = 0; column < 3; column += 1) m[row * 3 + column] += p * (to[index * 3 + column] - b[column]);
    }
  }
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = m;
  const n = [
    [xx + yy + zz, yz - zy, zx - xz, xy - yx],
    [yz - zy, xx - yy - zz, xy + yx, zx + xz],
    [zx - xz, xy + yx, yy - xx - zz, yz + zy],
    [xy - yx, zx + xz, yz + zy, zz - xx - yy],
  ];
  // The rotation is the eigenvector with the largest eigenvalue; the shift makes all of them positive.
  const shift = Math.sqrt(fromSize * toSize) + 1e-6;
  let q = [1, 0.01, 0.01, 0.01];
  for (let step = 0; step < 40; step += 1) {
    const next = n.map((row, index) => row.reduce((sum, value, column) => sum + value * q[column], shift * q[index]));
    const length = Math.hypot(...next) || 1;
    q = next.map((value) => value / length);
  }
  const [w, x, y, z] = q;
  const rotation: Matrix = [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];
  return { rotation, scale: Math.sqrt(toSize / Math.max(1e-6, fromSize)), center: b };
}

/** Builds a rotation from head angles in radians: roll, then pitch, then yaw. */
export function rotationFrom(yaw: number, pitch: number, roll: number): Matrix {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
  return [
    cr * cy - sr * sp * sy, -sr * cp, cr * sy + sr * sp * cy,
    sr * cy + cr * sp * sy, cr * cp, sr * sy - cr * sp * cy,
    -cp * sy, sp, cp * cy,
  ];
}

function anglesFrom(r: Matrix) {
  return { yaw: Math.atan2(-r[6], r[8]), pitch: Math.asin(Math.max(-1, Math.min(1, r[7]))), roll: Math.atan2(-r[1], r[4]) };
}

function median(values: number[]) {
  const sorted = [...values].sort((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

/** Averages each value with its neighbours in time. Works on the finished track, so it adds no delay. */
function smooth(values: number[], times: number[], seconds: number) {
  return values.map((_, index) => {
    let sum = 0;
    let weight = 0;
    for (const direction of [-1, 1]) {
      for (let other = direction < 0 ? index : index + 1; other >= 0 && other < values.length; other += direction) {
        const distance = (times[other] - times[index]) / seconds;
        if (Math.abs(distance) > 3) break;
        const share = Math.exp(-distance * distance / 2);
        sum += values[other] * share;
        weight += share;
      }
    }
    return sum / weight;
  });
}

/** Lets small angles through and eases large ones towards `limit`: a single picture can't show the side of a head. */
const softLimit = (value: number, limit: number) => limit * Math.tanh(value / limit);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function buildPoses(portrait: Landmarks, readings: FaceReading[]): CharacterPose[] {
  const times = readings.map((reading) => reading.time);
  const origin = steadyCenter(portrait);
  const faceHeight = Math.hypot(portrait[152 * 3] - portrait[10 * 3], portrait[152 * 3 + 1] - portrait[10 * 3 + 1]);
  const aligned = readings.map((reading) => {
    const fit = alignFaces(portrait, reading.points);
    const own = new Float32Array(LANDMARK_COUNT * 3);
    const r = fit.rotation;
    for (let index = 0; index < LANDMARK_COUNT; index += 1) {
      const x = (reading.points[index * 3] - fit.center[0]) / fit.scale;
      const y = (reading.points[index * 3 + 1] - fit.center[1]) / fit.scale;
      const z = (reading.points[index * 3 + 2] - fit.center[2]) / fit.scale;
      own[index * 3] = r[0] * x + r[3] * y + r[6] * z + origin[0];
      own[index * 3 + 1] = r[1] * x + r[4] * y + r[7] * z + origin[1];
      own[index * 3 + 2] = r[2] * x + r[5] * y + r[8] * z + origin[2];
    }
    return { ...fit, own, ...anglesFrom(r) };
  });

  // The speaker's resting face: the middle of the frames in which the mouth is most closed.
  const gaps = aligned.map(({ own }) => own[14 * 3 + 1] - own[13 * 3 + 1]);
  const calm = gaps.map((gap, index) => ({ gap, index })).sort((first, second) => first.gap - second.gap)
    .slice(0, Math.max(1, Math.ceil(gaps.length * 0.25)));
  const stride = Math.max(1, Math.floor(calm.length / 120));
  const samples = calm.filter((_, index) => index % stride === 0).map(({ index }) => aligned[index].own);
  const rest = new Float32Array(LANDMARK_COUNT * 3);
  for (let index = 0; index < rest.length; index += 1) rest[index] = median(samples.map((sample) => sample[index]));

  const track = (values: number[], seconds: number) => smooth(values, times, seconds);
  const usual = { yaw: median(aligned.map((item) => item.yaw)), pitch: median(aligned.map((item) => item.pitch)), roll: median(aligned.map((item) => item.roll)) };
  // Most of a steady tilt comes from where the camera stands, not from the speaker.
  const yaw = track(aligned.map((item) => softLimit(item.yaw - usual.yaw * 0.75, 0.38)), 0.05);
  const pitch = track(aligned.map((item) => softLimit(item.pitch - usual.pitch * 0.85, 0.28)), 0.05);
  const roll = track(aligned.map((item) => softLimit(item.roll - usual.roll * 0.5, 0.4)), 0.05);
  const x = track(aligned.map((item) => item.center[0]), 0.05);
  const y = track(aligned.map((item) => item.center[1]), 0.05);
  const scale = track(aligned.map((item) => item.scale), 0.12);
  const usualBlink = [0, 1].map((eye) => median(readings.map((reading) => reading.blink[eye])));
  // The blink score is often low for eyes that are plainly shut, so the opening between the lids counts too.
  const openings = aligned.map(({ own }) => EYES.map((eye) => {
    const lid = (index: number) => own[eye.lower[index] * 3 + 1] - own[eye.upper[index] * 3 + 1];
    return (lid(3) + lid(4) + lid(5)) / 3;
  }));
  const usualOpening = [0, 1].map((eye) => median(openings.map((opening) => opening[eye])));
  const usualGaze = [0, 1].map((axis) => median(readings.map((reading) => reading.gaze[axis])));
  const gazeX = track(readings.map((reading) => clamp(reading.gaze[0] - usualGaze[0] * 0.7, -1, 1)), 0.03);
  const gazeY = track(readings.map((reading) => clamp(reading.gaze[1] - usualGaze[1] * 0.7, -1, 1)), 0.03);

  const limit = faceHeight * 0.3;
  return readings.map((reading, index) => {
    const before = aligned[Math.max(0, index - 1)].own;
    const now = aligned[index].own;
    const after = aligned[Math.min(aligned.length - 1, index + 1)].own;
    const expression = new Float32Array(LANDMARK_COUNT * 3);
    for (let value = 0; value < expression.length; value += 1) {
      expression[value] = clamp(before[value] * 0.15 + now[value] * 0.7 + after[value] * 0.15 - rest[value], -limit, limit);
    }
    const mouth = new Float32Array((UPPER_LIP.length + LOWER_LIP.length) * 2);
    [...UPPER_LIP, ...LOWER_LIP].forEach((landmark, position) => {
      mouth[position * 2] = reading.points[landmark * 3];
      mouth[position * 2 + 1] = reading.points[landmark * 3 + 1];
    });
    const blink = reading.blink.map((value, eye) => clamp(Math.max(
      (value - usualBlink[eye] - 0.08) / Math.max(0.25, 0.7 - usualBlink[eye]),
      (0.85 - openings[index][eye] / Math.max(0.5, usualOpening[eye])) / 0.28,
    ), 0, 1)) as [number, number];
    return {
      time: reading.time, x: x[index], y: y[index], scale: scale[index], yaw: yaw[index], pitch: pitch[index], roll: roll[index],
      expression, blink, gaze: [gazeX[index], gazeY[index]], mouth,
    };
  });
}

export type CharacterPlacement = { size: number; offsetY: number };

/** How much larger than the speaker a character may be drawn so that its picture still reaches the bottom of the frame. */
const MAX_ENLARGEMENT = 2.4;

/** Sizes the character so its body never ends above the bottom of the frame. */
export function placeCharacter(poses: CharacterPose[], portrait: Landmarks, portraitHeight: number, headTop: number, frameHeight: number): CharacterPlacement {
  const center = steadyCenter(portrait)[1];
  let size = 1;
  let offsetY = 0;
  const lowest = Math.min(...poses.map((pose) => pose.y));
  const typicalScale = median(poses.map((pose) => pose.scale));
  for (let step = 0; step < 4; step += 1) {
    size = Math.max(1, ...poses.map((pose) => (frameHeight * 1.01 - pose.y - offsetY) / ((portraitHeight - center) * pose.scale)));
    // Enlarging pushes the hair up, so move the character down to keep it in the picture.
    if (size > 1.02) offsetY = Math.max(0, frameHeight * 0.03 - (lowest - (center - headTop) * typicalScale * size));
  }
  if (size > MAX_ENLARGEMENT) {
    throw new Error("The person is too far from the camera for an animated character. Use a video that shows them from about the waist up, or try the realistic swap.");
  }
  return { size, offsetY };
}
