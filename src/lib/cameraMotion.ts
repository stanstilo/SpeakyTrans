/** One frame prepared for motion measurement: blurred brightness, plus the pixels that belong to the person. */
export type MotionFrame = { luma: Float32Array; person: Uint8Array; size: number };
export type MotionShift = { x: number; y: number };

/** Frames are measured at this size. Shifts are found to a fraction of a pixel, so a larger one gains little. */
export const MOTION_SIZE = 128;
const PERSON_MARGIN = 3;
const COARSE_STEP = 4;
const COARSE_RADIUS = 3;
const MAX_SHIFT = COARSE_STEP * (COARSE_RADIUS + 2);

function boxBlur(source: Float32Array, size: number): Float32Array {
  const rows = new Float32Array(source.length);
  const result = new Float32Array(source.length);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      rows[index] = (source[x > 0 ? index - 1 : index] + source[index] + source[x < size - 1 ? index + 1 : index]) / 3;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      result[index] = (rows[y > 0 ? index - size : index] + rows[index] + rows[y < size - 1 ? index + size : index]) / 3;
    }
  }
  return result;
}

/** Marks every pixel within PERSON_MARGIN of the person, so their moving outline is not mistaken for the room. */
function growPerson(confidence: ArrayLike<number>, size: number): Uint8Array {
  const rows = new Uint8Array(size * size);
  const result = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (Number(confidence[y * size + x]) < 0.15) continue;
      rows.fill(1, y * size + Math.max(0, x - PERSON_MARGIN), y * size + Math.min(size - 1, x + PERSON_MARGIN) + 1);
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (!rows[y * size + x]) continue;
      for (let row = Math.max(0, y - PERSON_MARGIN); row <= Math.min(size - 1, y + PERSON_MARGIN); row += 1) result[row * size + x] = 1;
    }
  }
  return result;
}

export function prepareMotionFrame(rgba: ArrayLike<number>, confidence: ArrayLike<number>, size: number): MotionFrame {
  const luma = new Float32Array(size * size);
  for (let index = 0; index < luma.length; index += 1) {
    luma[index] = rgba[index * 4] * 0.299 + rgba[index * 4 + 1] * 0.587 + rgba[index * 4 + 2] * 0.114;
  }
  return { luma: boxBlur(boxBlur(luma, size), size), person: growPerson(confidence, size), size };
}

/** Average brightness difference for a whole-pixel shift, ignoring overall exposure changes. */
function shiftError(previous: MotionFrame, current: MotionFrame, points: number[], shiftX: number, shiftY: number) {
  const { size } = previous;
  let sum = 0;
  let count = 0;
  const differences: number[] = [];
  for (const point of points) {
    const x = point % size + shiftX;
    const y = Math.floor(point / size) + shiftY;
    if (x < 0 || y < 0 || x >= size || y >= size) continue;
    const target = y * size + x;
    if (current.person[target]) continue;
    const difference = current.luma[target] - previous.luma[point];
    differences.push(difference);
    sum += difference;
    count += 1;
  }
  if (count < points.length * 0.5) return Number.POSITIVE_INFINITY;
  const mean = sum / count;
  return differences.reduce((total, difference) => total + Math.abs(difference - mean), 0) / count;
}

/**
 * Measures how far the room moved between two frames, in pixels. Rooms don't move, so this is camera movement.
 * Returns null when too little of the room is visible to tell.
 */
export function measureRoomShift(previous: MotionFrame, current: MotionFrame): MotionShift | null {
  const { size, luma } = previous;
  const points: number[] = [];
  const coarsePoints: number[] = [];
  for (let y = 2; y < size - 2; y += 2) {
    for (let x = 2; x < size - 2; x += 2) {
      const index = y * size + x;
      if (previous.person[index]) continue;
      points.push(index);
      if (x % 8 === 2 && y % 8 === 2) coarsePoints.push(index);
    }
  }
  if (points.length < size * size / 4 * 0.04 || coarsePoints.length < 20) return null;

  // Find large jumps first. A plain wall matches everywhere, so only move off zero for a clearly better match.
  const stillError = shiftError(previous, current, coarsePoints, 0, 0);
  let bestError = stillError * 0.8;
  let shiftX = 0;
  let shiftY = 0;
  for (let y = -COARSE_RADIUS; y <= COARSE_RADIUS; y += 1) {
    for (let x = -COARSE_RADIUS; x <= COARSE_RADIUS; x += 1) {
      const error = shiftError(previous, current, coarsePoints, x * COARSE_STEP, y * COARSE_STEP);
      if (error < bestError) {
        bestError = error;
        shiftX = x * COARSE_STEP;
        shiftY = y * COARSE_STEP;
      }
    }
  }

  // Refine to a fraction of a pixel, giving little weight to points that disagree, such as other moving things.
  let brightness = 0;
  for (let iteration = 0; iteration < 8; iteration += 1) {
    let count = 0;
    let xx = 0; let xy = 0; let yy = 0; let x1 = 0; let y1 = 0; let weightSum = 0;
    let xr = 0; let yr = 0; let r1 = 0;
    for (const point of points) {
      const x = point % size + shiftX;
      const y = Math.floor(point / size) + shiftY;
      const left = Math.floor(x);
      const top = Math.floor(y);
      if (left < 0 || top < 0 || left >= size - 1 || top >= size - 1) continue;
      const target = top * size + left;
      if (current.person[target]) continue;
      const fx = x - left;
      const fy = y - top;
      const value = (current.luma[target] * (1 - fx) + current.luma[target + 1] * fx) * (1 - fy)
        + (current.luma[target + size] * (1 - fx) + current.luma[target + size + 1] * fx) * fy;
      const gradientX = (luma[point + 1] - luma[point - 1]) / 2;
      const gradientY = (luma[point + size] - luma[point - size]) / 2;
      const residual = value - luma[point];
      const weight = 1 / (1 + ((residual - brightness) / 12) ** 2);
      count += 1;
      weightSum += weight;
      xx += weight * gradientX * gradientX;
      xy += weight * gradientX * gradientY;
      yy += weight * gradientY * gradientY;
      x1 += weight * gradientX;
      y1 += weight * gradientY;
      xr += weight * gradientX * residual;
      yr += weight * gradientY * residual;
      r1 += weight * residual;
    }
    if (count < points.length * 0.4 || !weightSum) return null;
    brightness = r1 / weightSum;
    // Damping keeps a direction with no visible detail at zero instead of following noise.
    const damping = count * 0.5;
    const a = xx - x1 * x1 / weightSum + damping;
    const b = xy - x1 * y1 / weightSum;
    const d = yy - y1 * y1 / weightSum + damping;
    const right = xr - x1 * brightness;
    const down = yr - y1 * brightness;
    const determinant = a * d - b * b;
    const stepX = (d * right - b * down) / determinant;
    const stepY = (a * down - b * right) / determinant;
    shiftX -= stepX;
    shiftY -= stepY;
    if (Math.abs(stepX) + Math.abs(stepY) < 0.01) break;
  }
  if (!Number.isFinite(shiftX + shiftY) || Math.abs(shiftX) > MAX_SHIFT || Math.abs(shiftY) > MAX_SHIFT) return null;
  return { x: shiftX, y: shiftY };
}

/** The furthest a correction can move the person, as a fraction of the frame. */
const MAX_CORRECTION = 0.04;
/** Enlarges the person just enough that MAX_CORRECTION never uncovers an edge of the frame. */
export const STEADY_ZOOM = 1 + MAX_CORRECTION * 2;
/** Movement slower than about this many seconds counts as deliberate and is followed instead of cancelled. */
const FOLLOW_SECONDS = 1.2;

/** Turns room shifts into the opposite shift for the person. All values are fractions of the frame. */
export class CameraSteadier {
  correction: MotionShift = { x: 0, y: 0 };

  reset() {
    this.correction = { x: 0, y: 0 };
  }

  update(shift: MotionShift, seconds: number) {
    const keep = Math.exp(-Math.max(0, seconds) / FOLLOW_SECONDS);
    const next = (correction: number, moved: number) =>
      Math.max(-MAX_CORRECTION, Math.min(MAX_CORRECTION, (correction - moved) * keep));
    this.correction = { x: next(this.correction.x, shift.x), y: next(this.correction.y, shift.y) };
  }
}
