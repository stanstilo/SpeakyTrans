import type { SceneId, ScenePlacement, VideoTransitionId } from "../types";

/** Motion-graphics looks shared by the cinematic transitions and the intro/outro scenes. Drawn the same way in preview and export. */

type Context = CanvasRenderingContext2D;
/** Paints one full frame of a clip. */
type Paint = (context: Context) => void;

const CREAM = "#f3f2da";
const NAVY = { dark: "#15124a", light: "#f4f1dc" };
const CRIMSON = { dark: "#4a001c", light: "#ff8d8f" };
const GOLD = ["#8a6112", "#f8df84", "#c4902a", "#fff3b8"];

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };
const easeOut = (value: number) => 1 - (1 - clamp(value)) ** 3;
/** The same "random" number from 0 to 1 every time, so every frame and the export agree. */
const random = (index: number, salt: number) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const layers = new Map<string, HTMLCanvasElement>();
function getLayer(name: string, width: number, height: number) {
  let canvas = layers.get(name);
  if (!canvas) {
    canvas = document.createElement("canvas");
    layers.set(name, canvas);
  }
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, width, height);
  return { canvas, context };
}

let glowSprite: HTMLCanvasElement | null = null;
function getGlow() {
  if (glowSprite) return glowSprite;
  glowSprite = document.createElement("canvas");
  glowSprite.width = glowSprite.height = 64;
  const context = glowSprite.getContext("2d")!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.3, "rgba(255,255,255,.75)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return glowSprite;
}

/** Fills the current clip with a two-colour version of the frame. */
function paintDuotone(context: Context, paint: Paint, tone: { dark: string; light: string }, width: number, height: number) {
  paint(context);
  for (const [mode, color] of [["saturation", "#808080"], ["multiply", tone.light], ["screen", tone.dark]] as const) {
    context.globalCompositeOperation = mode;
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
  }
  context.globalCompositeOperation = "source-over";
}

/** A slanted dividing line. `x` is where it crosses the middle, `slant` how far the top leans right; both are fractions of the width. */
type Edge = { x: number; slant: number };

function clipBetween(context: Context, left: Edge, right: Edge, width: number, height: number) {
  context.beginPath();
  context.moveTo((left.x + left.slant) * width, 0);
  context.lineTo((right.x + right.slant) * width, 0);
  context.lineTo((right.x - right.slant) * width, height);
  context.lineTo((left.x - left.slant) * width, height);
  context.closePath();
  context.clip();
}

function inBand(context: Context, left: Edge, right: Edge, width: number, height: number, draw: () => void) {
  context.save();
  clipBetween(context, left, right, width, height);
  draw();
  context.restore();
}

function drawEdge(context: Context, edge: Edge, width: number, height: number, alpha = 1) {
  if (alpha <= 0) return;
  context.save();
  context.globalAlpha = alpha;
  context.beginPath();
  context.moveTo((edge.x + edge.slant) * width, 0);
  context.lineTo((edge.x - edge.slant) * width, height);
  context.shadowColor = "rgba(20,12,40,.55)";
  context.shadowBlur = width * 0.022;
  context.strokeStyle = "rgba(255,255,255,.95)";
  context.lineWidth = Math.max(1, Math.min(width, height) * 0.004);
  context.stroke();
  context.restore();
}

function drawCreamWash(context: Context, width: number, height: number, alpha: number) {
  context.globalAlpha = alpha;
  const gradient = context.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, "#fffef0");
  gradient.addColorStop(1, CREAM);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = 1;
}

function drawSparkles(context: Context, width: number, height: number, time: number, alpha: number, count = 110) {
  if (alpha <= 0) return;
  const unit = Math.min(width, height);
  const glow = getGlow();
  context.save();
  for (let index = 0; index < count; index += 1) {
    const depth = random(index, 4);
    // Dense near the top and thinning out below, drifting slowly downwards.
    const y = (random(index, 2) ** 1.7 + time * (0.02 + depth * 0.05)) % 1;
    const x = (random(index, 1) + Math.sin(time * 0.7 + index) * 0.012 + time * 0.012 * (depth - 0.5) + 1) % 1;
    const twinkle = 0.45 + 0.55 * Math.sin(time * (2 + depth * 4) + index * 1.7);
    const size = unit * (0.003 + depth ** 4 * 0.022);
    context.globalAlpha = alpha * Math.max(0.12, twinkle) * (1 - y * 0.45);
    context.drawImage(glow, x * width - size, y * height - size, size * 2, size * 2);
    if (depth > 0.93) {
      context.fillStyle = "#fff";
      const flare = size * 2.2 * Math.max(0, twinkle);
      context.fillRect(x * width - flare, y * height - unit * 0.0008, flare * 2, unit * 0.0016);
    }
  }
  context.restore();
}

function goldGradient(context: Context, size: number) {
  const gradient = context.createLinearGradient(-size, -size, size, size);
  GOLD.forEach((color, index) => gradient.addColorStop(index / (GOLD.length - 1), color));
  return gradient;
}

function drawGoldStar(context: Context, size: number) {
  const points = Array.from({ length: 12 }, (_, index) => {
    const angle = index * Math.PI / 6 - Math.PI / 2;
    const radius = index % 2 ? size * 0.46 : size;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius] as const;
  });
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(...point);
    context.lineTo(...next);
    context.closePath();
    context.fillStyle = index % 2 ? ["#f7dd86", "#e2b649", "#ffeeb0"][index % 3] : ["#a87920", "#8c6215", "#bf8f2d"][index % 3];
    context.fill();
  });
}

function drawGoldTree(context: Context, size: number) {
  const outline = [[0, -1], [0.34, -0.45], [0.2, -0.45], [0.5, 0.05], [0.32, 0.05], [0.62, 0.62], [0.72, 0.72], [0.66, 0.86]];
  context.beginPath();
  outline.forEach(([x, y], index) => (index ? context.lineTo(x * size, y * size) : context.moveTo(x * size, y * size)));
  [...outline].reverse().forEach(([x, y]) => context.lineTo(-x * size, y * size));
  context.closePath();
  context.lineJoin = "round";
  context.lineWidth = size * 0.085;
  context.strokeStyle = goldGradient(context, size);
  context.stroke();
}

function drawGoldRing(context: Context, size: number) {
  context.strokeStyle = goldGradient(context, size);
  context.lineWidth = size * 0.045;
  for (const [offset, radius] of [[0, 0.95], [0.06, 0.86]]) {
    context.beginPath();
    context.arc(offset * size, 0, radius * size, 0, Math.PI * 2);
    context.stroke();
  }
}

const ORNAMENTS = [
  { x: 0.09, length: 0.44, size: 0.13, draw: drawGoldTree },
  { x: 0.24, length: 0.27, size: 0.15, draw: drawGoldStar },
  { x: 0.36, length: 0.1, size: 0.12, draw: drawGoldRing },
  { x: 0.5, length: 0.18, size: 0.11, draw: drawGoldTree },
  { x: 0.63, length: 0.08, size: 0.13, draw: drawGoldStar },
  { x: 0.77, length: 0.2, size: 0.13, draw: drawGoldRing },
  { x: 0.91, length: 0.4, size: 0.12, draw: drawGoldTree },
];

/** Hanging decorations. `presence` runs from 0 (above the frame) to 1 (fully lowered). */
function drawOrnaments(context: Context, width: number, height: number, time: number, presence: number) {
  if (presence <= 0) return;
  const unit = Math.min(width, height);
  ORNAMENTS.forEach((item, index) => {
    const drop = easeOut(presence * 1.5 - random(index, 9) * 0.5);
    const size = item.size * unit;
    const length = item.length * height;
    const pivotY = (drop - 1) * (length + size * 2.4);
    context.save();
    context.translate(item.x * width, pivotY);
    context.rotate(Math.sin(time * 1.3 + index * 1.9) * (0.045 + (1 - drop) * 0.12));
    context.strokeStyle = "rgba(214,170,74,.95)";
    context.lineWidth = Math.max(1, unit * 0.0022);
    context.beginPath();
    context.moveTo(0, -height);
    context.lineTo(0, length);
    context.stroke();
    context.translate(0, length + size);
    context.shadowColor = "rgba(40,20,10,.35)";
    context.shadowBlur = size * 0.16;
    context.shadowOffsetY = size * 0.07;
    item.draw(context, size);
    context.restore();
  });
}

function drawBurn(context: Context, width: number, height: number, time: number, strength: number) {
  if (strength <= 0) return;
  context.save();
  context.globalCompositeOperation = "screen";
  const colors = ["255,92,18", "255,176,46", "255,46,24", "255,232,170"];
  for (let index = 0; index < 9; index += 1) {
    const x = width * (random(index, 11) + Math.sin(time * 1.7 + index * 2.1) * 0.22);
    const y = height * (random(index, 12) + Math.cos(time * 1.3 + index) * 0.18);
    const radius = Math.max(width, height) * (0.18 + random(index, 13) * 0.4) * (0.4 + strength * 0.8);
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    const color = colors[index % colors.length];
    gradient.addColorStop(0, `rgba(${color},${strength * 0.95})`);
    gradient.addColorStop(0.45, `rgba(${color},${strength * 0.42})`);
    gradient.addColorStop(1, `rgba(${color},0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  context.restore();
}

function drawLightBeam(context: Context, width: number, height: number, x: number, strength: number, color = "255,248,222") {
  if (strength <= 0) return;
  const half = width * 0.22;
  context.save();
  context.globalCompositeOperation = "screen";
  context.translate(x * width, height / 2);
  context.rotate(0.24);
  const gradient = context.createLinearGradient(-half, 0, half, 0);
  gradient.addColorStop(0, `rgba(${color},0)`);
  gradient.addColorStop(0.42, `rgba(${color},${strength * 0.4})`);
  gradient.addColorStop(0.5, `rgba(255,255,255,${strength})`);
  gradient.addColorStop(0.58, `rgba(${color},${strength * 0.4})`);
  gradient.addColorStop(1, `rgba(${color},0)`);
  context.fillStyle = gradient;
  context.fillRect(-half, -height * 1.6, half * 2, height * 3.2);
  context.restore();
}

/** Draws `paint` only where `mask` has been painted. */
function paintThroughMask(context: Context, paint: Paint, width: number, height: number, mask: (layer: Context) => void) {
  const layer = getLayer("mask", width, height);
  mask(layer.context);
  layer.context.globalCompositeOperation = "source-in";
  // Clips can be drawn in several steps, so flatten the frame first.
  const frame = getLayer("masked-frame", width, height);
  paint(frame.context);
  layer.context.drawImage(frame.canvas, 0, 0);
  context.drawImage(layer.canvas, 0, 0);
}

export const CINEMATIC_TRANSITION_IDS = [
  "glass-panels", "sparkle-wipe", "gold-ornaments", "film-burn", "light-sweep", "brush-stroke",
  "ink-spread", "slat-reveal", "diagonal-split", "cube-3d", "spin-zoom", "color-curtains",
] as const satisfies readonly VideoTransitionId[];

type CinematicTransitionId = typeof CINEMATIC_TRANSITION_IDS[number];

export function isCinematicTransition(type: VideoTransitionId): type is CinematicTransitionId {
  return (CINEMATIC_TRANSITION_IDS as readonly string[]).includes(type);
}

export function drawCinematicTransition(
  context: Context,
  type: CinematicTransitionId,
  progress: number,
  width: number,
  height: number,
  outgoing: Paint,
  incoming: Paint,
) {
  const p = clamp(progress);
  if (p === 0 || p === 1) {
    (p ? incoming : outgoing)(context);
    return;
  }
  const ease = smooth(p);
  const pulse = Math.sin(p * Math.PI);
  const time = p * 1.8;
  const unit = Math.min(width, height);

  if (type === "glass-panels") {
    const lead = -0.16 + (p * 0.45 + ease * 0.55) * 2.4;
    const edges: Edge[] = [
      { x: lead, slant: 0.1 }, { x: lead - 0.36, slant: -0.09 }, { x: lead - 0.72, slant: 0.1 }, { x: lead - 1.02, slant: -0.07 },
    ];
    const left: Edge = { x: -2, slant: 0 };
    outgoing(context);
    inBand(context, edges[1], edges[0], width, height, () => paintDuotone(context, outgoing, CRIMSON, width, height));
    inBand(context, edges[2], edges[1], width, height, () => paintDuotone(context, incoming, NAVY, width, height));
    inBand(context, edges[3], edges[2], width, height, () => {
      incoming(context);
      drawCreamWash(context, width, height, 0.86);
    });
    inBand(context, left, edges[3], width, height, () => incoming(context));
    edges.forEach((edge) => drawEdge(context, edge, width, height));
    drawSparkles(context, width, height, time, Math.min(1, pulse * 1.6), 130);
    return;
  }
  if (type === "sparkle-wipe") {
    const edge: Edge = { x: -0.2 + ease * 1.4, slant: 0.12 };
    outgoing(context);
    inBand(context, { x: -2, slant: 0 }, edge, width, height, () => incoming(context));
    drawLightBeam(context, width, height, edge.x, Math.min(1, pulse * 2), "255,214,130");
    context.save();
    const glow = getGlow();
    for (let index = 0; index < 150; index += 1) {
      const y = random(index, 21);
      const trail = random(index, 22) ** 2 * 0.42;
      const x = edge.x + edge.slant * (1 - 2 * y) - trail + Math.sin(time * 5 + index) * 0.008;
      const size = unit * (0.004 + random(index, 23) ** 3 * 0.022);
      context.globalAlpha = clamp(pulse * 2) * (1 - trail / 0.42) * (0.35 + 0.65 * Math.abs(Math.sin(time * 6 + index)));
      context.drawImage(glow, x * width - size, (y + trail * 0.12) * height - size, size * 2, size * 2);
    }
    context.restore();
    return;
  }
  if (type === "gold-ornaments") {
    // The panel closes, the clip changes behind it, and it opens the other way.
    const cover = clamp(pulse * 1.12);
    (p < 0.5 ? outgoing : incoming)(context);
    if (p > 0.12 && p < 0.88) {
      context.save();
      context.globalAlpha = smooth(pulse * 1.3 - 0.35);
      paintDuotone(context, p < 0.5 ? outgoing : incoming, CRIMSON, width, height);
      context.restore();
    }
    const near: Edge = p < 0.5 ? { x: -0.2, slant: 0.1 } : { x: 1.2 - cover * 1.45, slant: 0.1 };
    const far: Edge = p < 0.5 ? { x: -0.2 + cover * 1.45, slant: -0.1 } : { x: 1.25, slant: -0.1 };
    inBand(context, near, far, width, height, () => drawCreamWash(context, width, height, 1));
    if (p < 0.5) drawEdge(context, far, width, height);
    else drawEdge(context, near, width, height);
    drawOrnaments(context, width, height, time, clamp(pulse * 1.5));
    drawSparkles(context, width, height, time, clamp(pulse * 1.5), 90);
    return;
  }
  if (type === "film-burn") {
    outgoing(context);
    context.globalAlpha = smooth((p - 0.35) / 0.3);
    incoming(context);
    context.globalAlpha = 1;
    drawBurn(context, width, height, p * 3, pulse ** 1.4);
    context.fillStyle = `rgba(255,236,196,${clamp(1 - Math.abs(p - 0.5) * 6) * 0.85})`;
    context.fillRect(0, 0, width, height);
    return;
  }
  if (type === "light-sweep") {
    const x = -0.3 + ease * 1.6;
    outgoing(context);
    paintThroughMask(context, incoming, width, height, (layer) => {
      const gradient = layer.createLinearGradient((x - 0.22) * width, height * 0.1, (x + 0.06) * width, 0);
      gradient.addColorStop(0, "#fff");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      layer.fillStyle = gradient;
      layer.fillRect(0, 0, width, height);
    });
    drawLightBeam(context, width, height, x, clamp(pulse * 1.8));
    return;
  }
  if (type === "brush-stroke") {
    outgoing(context);
    paintThroughMask(context, incoming, width, height, (layer) => {
      const strokes = 6;
      const thickness = height / strokes * 1.7;
      for (let stroke = 0; stroke < strokes; stroke += 1) {
        const amount = smooth((p * 1.4 - stroke * 0.1) / 0.85);
        if (amount <= 0) continue;
        const y = (stroke + 0.5) * height / strokes;
        const reversed = stroke % 2 === 1;
        // Each stroke is many bristles of slightly different length, for a ragged painted end.
        for (let bristle = 0; bristle < 26; bristle += 1) {
          const seed = stroke * 40 + bristle;
          const reach = amount * (1.28 + random(seed, 31) * 0.1) - (1 - amount) * random(seed, 32) * 0.2;
          const offset = (bristle / 25 - 0.5) * thickness;
          layer.strokeStyle = "#fff";
          layer.lineWidth = thickness / 26 * (1.35 + random(seed, 33) * 0.9);
          layer.beginPath();
          const start = reversed ? 1.12 : -0.12;
          const end = reversed ? 1.12 - reach : -0.12 + reach;
          layer.moveTo(start * width, y + offset + height * 0.03);
          layer.quadraticCurveTo((start + end) / 2 * width, y + offset - height * 0.04, end * width, y + offset + height * 0.02);
          layer.stroke();
        }
      }
      layer.globalAlpha = smooth((p - 0.8) / 0.2);
      layer.fillStyle = "#fff";
      layer.fillRect(0, 0, width, height);
      layer.globalAlpha = 1;
    });
    return;
  }
  if (type === "ink-spread") {
    outgoing(context);
    paintThroughMask(context, incoming, width, height, (layer) => {
      const reach = Math.hypot(width, height);
      const glow = getGlow();
      for (let index = 0; index < 34; index += 1) {
        const angle = random(index, 41) * Math.PI * 2;
        const distance = random(index, 42) * 0.55 * reach * ease;
        const size = reach * (0.1 + random(index, 43) * 0.5) * clamp(ease * 1.3 - random(index, 44) * 0.3) * 1.15;
        if (size <= 0) continue;
        const x = width / 2 + Math.cos(angle) * distance;
        const y = height / 2 + Math.sin(angle) * distance;
        // Two passes give a mostly solid blot with a soft, irregular rim.
        layer.drawImage(glow, x - size, y - size, size * 2, size * 2);
        layer.drawImage(glow, x - size, y - size, size * 2, size * 2);
      }
      layer.globalAlpha = smooth((p - 0.72) / 0.28);
      layer.fillStyle = "#fff";
      layer.fillRect(0, 0, width, height);
      layer.globalAlpha = 1;
    });
    return;
  }
  if (type === "slat-reveal") {
    outgoing(context);
    const slats = 7;
    const slant = 0.06;
    for (let index = 0; index < slats; index += 1) {
      const amount = smooth(p * 1.7 - index / slats * 0.7);
      if (amount <= 0) continue;
      const start = -slant + index * (1 + slant * 2) / slats;
      const end = start + (1 + slant * 2) / slats * amount;
      inBand(context, { x: start, slant }, { x: end + 0.001, slant }, width, height, () => {
        context.translate((1 - amount) * width * 0.09, 0);
        context.translate(width / 2, height / 2);
        const zoom = 1 + (1 - amount) * 0.22;
        context.scale(zoom, zoom);
        context.translate(-width / 2, -height / 2);
        incoming(context);
      });
      drawEdge(context, { x: end, slant }, width, height, clamp((1 - amount) * 4));
    }
    return;
  }
  if (type === "diagonal-split") {
    context.save();
    const zoom = 1.25 - ease * 0.25;
    context.translate(width / 2, height / 2);
    context.scale(zoom, zoom);
    context.translate(-width / 2, -height / 2);
    incoming(context);
    context.restore();
    context.fillStyle = `rgba(10,8,18,${(1 - ease) * 0.55})`;
    context.fillRect(0, 0, width, height);
    const middle: Edge = { x: 0.5, slant: 0.16 };
    for (const side of [-1, 1]) {
      context.save();
      context.translate(side * ease * width * 0.72, -side * ease * height * 0.12);
      inBand(context, side < 0 ? { x: -1, slant: 0 } : middle, side < 0 ? middle : { x: 2, slant: 0 }, width, height, () => outgoing(context));
      drawEdge(context, middle, width, height, clamp(p * 8));
      context.restore();
    }
    return;
  }
  if (type === "cube-3d") {
    context.fillStyle = "#0d0b14";
    context.fillRect(0, 0, width, height);
    const angle = ease * Math.PI / 2;
    const frames = [
      { name: "cube-out", paint: outgoing, turn: -angle },
      { name: "cube-in", paint: incoming, turn: Math.PI / 2 - angle },
    ].sort((first, second) => Math.abs(second.turn) - Math.abs(first.turn));
    const distance = 2.6;
    for (const { name, paint, turn } of frames) {
      if (Math.cos(turn) <= 0.01) continue;
      const face = getLayer(name, width, height);
      paint(face.context);
      const project = (u: number) => {
        // u runs from -1 to 1 across the face, which sits one unit in front of the cube's centre.
        const x = u * Math.cos(turn) + Math.sin(turn);
        const z = -u * Math.sin(turn) + Math.cos(turn);
        const scale = (distance - 1) / (distance - z);
        return { x: width / 2 + x * scale * width / 2, scale };
      };
      const slices = 72;
      const zoomOut = 1 - pulse * 0.12;
      for (let slice = 0; slice < slices; slice += 1) {
        const from = project(slice / slices * 2 - 1);
        const to = project((slice + 1) / slices * 2 - 1);
        const x1 = width / 2 + (from.x - width / 2) * zoomOut;
        const x2 = width / 2 + (to.x - width / 2) * zoomOut;
        if (x2 <= x1) continue;
        const sliceHeight = height * (from.scale + to.scale) / 2 * zoomOut;
        context.drawImage(face.canvas, slice * width / slices, 0, width / slices, height, x1, (height - sliceHeight) / 2, x2 - x1 + 1, sliceHeight);
      }
      const left = width / 2 + (project(-1).x - width / 2) * zoomOut;
      const right = width / 2 + (project(1).x - width / 2) * zoomOut;
      context.fillStyle = `rgba(8,6,16,${Math.abs(Math.sin(turn)) * 0.62})`;
      context.fillRect(left, 0, right - left, height);
    }
    return;
  }
  if (type === "spin-zoom") {
    const paint = p < 0.5 ? outgoing : incoming;
    const turn = p < 0.5 ? smooth(p * 2) ** 2 : -((1 - smooth(p * 2 - 1)) ** 2);
    const flat = getLayer("spin", width, height);
    paint(flat.context);
    const ghosts = 7;
    for (let index = 0; index < ghosts; index += 1) {
      const lag = index / ghosts * pulse * 0.16;
      context.save();
      context.globalAlpha = 1 / (index + 1);
      context.translate(width / 2, height / 2);
      context.rotate((turn - Math.sign(turn) * lag) * 1.5);
      const zoom = 1 + Math.abs(turn) * 1.5 + lag;
      context.scale(zoom, zoom);
      context.drawImage(flat.canvas, -width / 2, -height / 2);
      context.restore();
    }
    return;
  }
  // color-curtains
  const colors = ["#e8334a", "#f3b63f", "#f3f2da", "#5a43c9"];
  (p < 0.5 ? outgoing : incoming)(context);
  colors.forEach((color, index) => {
    const delay = index * 0.09;
    const front = -0.25 + smooth((p - delay) / 0.4) * 1.6;
    const back = -0.25 + smooth((p - 0.3 - delay) / 0.42) * 1.6;
    if (front - back < 0.005) return;
    inBand(context, { x: back, slant: 0.1 }, { x: front, slant: 0.1 }, width, height, () => {
      context.fillStyle = color;
      context.fillRect(0, 0, width, height);
    });
  });
}

export const SCENES: { id: SceneId; name: string; description: string }[] = [
  { id: "glass-panels", name: "Glass Panels", description: "Slanted cream, navy and red panels with sparkles." },
  { id: "gold-celebration", name: "Golden Celebration", description: "Hanging gold stars, trees and rings." },
  { id: "light-rays", name: "Light Rays", description: "Soft beams and floating dust from above." },
  { id: "film-burn", name: "Film Burn", description: "Warm projector burns drifting over the shot." },
  { id: "bold-bars", name: "Bold Bars", description: "Bright slanted colour bars slide into place." },
  { id: "cinema", name: "Cinema Title", description: "Widescreen bars with a clean, slow title." },
];

export type SceneOptions = {
  scene: SceneId;
  /** Seconds since the scene started. */
  time: number;
  duration: number;
  placement: ScenePlacement;
  width: number;
  height: number;
  title: string;
  fontFamily: string;
  fontWeight: number;
  color: string;
  /** Percentage of the frame height. */
  fontSize: number;
  positionX: number;
  positionY: number;
};

function drawSceneTitle(context: Context, options: SceneOptions, presence: number, staggered: boolean) {
  const words = options.title.trim().split(/\s+/).filter(Boolean);
  if (!words.length || presence <= 0) return;
  const { width, height } = options;
  let size = height * options.fontSize / 100;
  context.save();
  const setFont = () => { context.font = `${options.fontWeight} ${size}px ${options.fontFamily}`; };
  setFont();
  const maxWidth = width * 0.86;
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  lines.push(line);
  if (staggered && lines.length === 1 && words.length > 1) {
    const lengthOf = (items: string[]) => items.join(" ").length;
    let middle = 1;
    for (let index = 2; index < words.length; index += 1) {
      const difference = (split: number) => Math.abs(lengthOf(words.slice(0, split)) - lengthOf(words.slice(split)));
      if (difference(index) < difference(middle)) middle = index;
    }
    lines.splice(0, 1, words.slice(0, middle).join(" "), words.slice(middle).join(" "));
  }
  const step = staggered && lines.length > 1 ? 0.09 : 0;
  const widest = Math.max(...lines.map((item) => context.measureText(item).width));
  if (widest > maxWidth) {
    size *= maxWidth / widest;
    setFont();
  }
  const lineHeight = size * 1.04;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = options.color;
  context.shadowColor = "rgba(20,10,30,.6)";
  context.shadowBlur = size * 0.14;
  context.shadowOffsetY = size * 0.05;
  lines.forEach((item, index) => {
    const appear = easeOut(presence * 1.5 - index * 0.25);
    const half = context.measureText(item).width / 2;
    const wanted = width * options.positionX / 100 + (index - (lines.length - 1) / 2) * step * width;
    const x = Math.max(half + width * 0.02, Math.min(width - half - width * 0.02, wanted));
    context.globalAlpha = appear;
    context.fillText(item, x + (1 - appear) * (index % 2 ? 1 : -1) * width * 0.12,
      height * options.positionY / 100 + (index - (lines.length - 1) / 2) * lineHeight);
  });
  context.restore();
}

/** Draws one frame of an intro, outro or in-between scene over `paint`, the video beneath it. */
export function drawScene(context: Context, paint: Paint, options: SceneOptions) {
  const { scene, time, duration, placement, width, height } = options;
  const pace = Math.min(1, duration / 3);
  const remaining = duration - time;
  // Intros open already in place and outros end in place, so neither starts or stops on a bare shot.
  const entered = placement === "intro" ? 1 : easeOut(time / (0.9 * pace));
  const staying = placement === "outro" ? 1 : easeOut(remaining / (0.9 * pace));
  const presence = Math.min(entered, staying);
  const cover = placement === "intro" ? 1 - smooth(time / (0.8 * pace))
    : placement === "outro" ? 1 - smooth(remaining / (0.8 * pace)) : 0;
  const titlePresence = Math.min(clamp((time - 0.35 * pace) / (0.8 * pace)), staying);
  let coverColor = "#08070d";
  context.save();
  paint(context);

  if (scene === "glass-panels") {
    coverColor = CREAM;
    const drift = Math.sin(time * 0.5) * 0.014;
    const first: Edge = { x: -0.3 + presence * 0.6 + drift, slant: -0.055 };
    const second: Edge = { x: 1.3 - presence * 0.66 - drift, slant: 0.075 };
    inBand(context, first, second, width, height, () => {
      context.globalAlpha = presence;
      const tinted = getLayer("scene-tint", width, height);
      paintDuotone(tinted.context, paint, NAVY, width, height);
      context.drawImage(tinted.canvas, 0, 0);
    });
    inBand(context, second, { x: 2, slant: 0 }, width, height, () => paintDuotone(context, paint, CRIMSON, width, height));
    inBand(context, { x: -1, slant: 0 }, first, width, height, () => {
      drawCreamWash(context, width, height, 0.94);
    });
    drawEdge(context, first, width, height);
    drawEdge(context, second, width, height);
    drawLightBeam(context, width, height, ((time * 0.28) % 1.8) - 0.4, 0.35 * presence);
    drawSparkles(context, width, height, time, presence, 150);
  } else if (scene === "gold-celebration") {
    coverColor = CREAM;
    const tinted = getLayer("scene-tint", width, height);
    paintDuotone(tinted.context, paint, CRIMSON, width, height);
    context.globalAlpha = presence;
    context.drawImage(tinted.canvas, 0, 0);
    context.globalAlpha = 1;
    const slide = (1 - presence) * -0.75;
    const left: Edge = { x: 0.1 + slide, slant: 0.05 };
    const right: Edge = { x: 0.44 + slide + Math.sin(time * 0.5) * 0.01, slant: -0.05 };
    inBand(context, left, right, width, height, () => drawCreamWash(context, width, height, 0.96));
    drawEdge(context, left, width, height, presence);
    drawEdge(context, right, width, height, presence);
    drawOrnaments(context, width, height, time, presence);
    drawSparkles(context, width, height, time, presence, 110);
  } else if (scene === "light-rays") {
    context.fillStyle = `rgba(10,12,34,${presence * 0.5})`;
    context.fillRect(0, 0, width, height);
    context.globalCompositeOperation = "screen";
    const reach = Math.hypot(width, height);
    for (let index = 0; index < 9; index += 1) {
      const angle = (index - 4) * 0.17 + Math.sin(time * 0.35 + index) * 0.05;
      const spread = 0.028 + random(index, 51) * 0.04;
      const strength = presence * (0.18 + 0.16 * Math.sin(time * 0.9 + index * 2.3));
      context.save();
      context.translate(width / 2, -height * 0.12);
      context.rotate(angle);
      const gradient = context.createLinearGradient(0, 0, 0, reach);
      gradient.addColorStop(0, `rgba(255,238,190,${Math.max(0, strength) * 1.7})`);
      gradient.addColorStop(1, "rgba(255,210,140,0)");
      context.fillStyle = gradient;
      context.beginPath();
      context.moveTo(0, 0);
      context.lineTo(-spread * reach, reach);
      context.lineTo(spread * reach, reach);
      context.closePath();
      context.fill();
      context.restore();
    }
    context.globalCompositeOperation = "source-over";
    drawSparkles(context, width, height, time * 0.7, presence * 0.8, 80);
  } else if (scene === "film-burn") {
    coverColor = "#fff0d2";
    context.fillStyle = `rgba(48,16,4,${presence * 0.34})`;
    context.fillRect(0, 0, width, height);
    drawBurn(context, width, height, time * 0.8, presence * (0.42 + 0.14 * Math.sin(time * 2.4)));
  } else if (scene === "bold-bars") {
    coverColor = "#e8334a";
    context.fillStyle = `rgba(14,10,30,${presence * 0.38})`;
    context.fillRect(0, 0, width, height);
    ["#5a43c9", "#e8334a", "#f3b63f"].forEach((color, index) => {
      const slide = easeOut(presence * 1.4 - index * 0.2);
      const bob = Math.sin(time * 0.8 + index) * 0.006;
      const inner = 0.2 - index * 0.066 + bob;
      context.fillStyle = color;
      inBand(context, { x: -1, slant: 0 }, { x: -0.15 + slide * (0.15 + inner), slant: 0.07 }, width, height, () => context.fillRect(0, 0, width, height));
      inBand(context, { x: 1.15 - slide * (0.15 + inner), slant: 0.07 }, { x: 2, slant: 0 }, width, height, () => context.fillRect(0, 0, width, height));
    });
  } else {
    context.fillStyle = `rgba(6,6,12,${presence * 0.4})`;
    context.fillRect(0, 0, width, height);
    const bar = height * 0.115 * presence;
    context.fillStyle = "#000";
    context.fillRect(0, 0, width, bar);
    context.fillRect(0, height - bar, width, bar);
    const line = width * 0.24 * easeOut(titlePresence);
    context.fillStyle = options.color;
    context.globalAlpha = titlePresence * 0.85;
    context.fillRect(width * options.positionX / 100 - line / 2, height * (options.positionY + options.fontSize * 0.95) / 100, line, Math.max(1, height * 0.003));
    context.globalAlpha = 1;
  }

  drawSceneTitle(context, options, titlePresence, scene === "glass-panels" || scene === "gold-celebration");
  if (cover > 0) {
    context.globalAlpha = cover;
    context.fillStyle = coverColor;
    context.fillRect(0, 0, width, height);
  }
  context.restore();
}
