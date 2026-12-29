import { drawCinematicTransition, isCinematicTransition } from "./cinematicLooks";
import type { VideoSegment, VideoTransition, VideoTransitionId } from "../types";

export type VideoTransitionCategory = "Cinematic" | "Essential" | "Directional" | "Geometric" | "Creative";

export const VIDEO_TRANSITIONS: {
  id: VideoTransitionId;
  name: string;
  category: VideoTransitionCategory;
  description: string;
  /** Starting length in seconds, for looks that need more time than usual. */
  duration?: number;
}[] = [
  { id: "glass-panels", name: "Glass Panels", category: "Cinematic", description: "Slanted cream, navy and red panels sweep past with sparkles.", duration: 1.8 },
  { id: "gold-ornaments", name: "Golden Ornaments", category: "Cinematic", description: "Gold stars, trees and rings drop in over a cream panel.", duration: 2.2 },
  { id: "sparkle-wipe", name: "Sparkle Wipe", category: "Cinematic", description: "A glowing edge crosses the frame, trailing glitter.", duration: 1.4 },
  { id: "light-sweep", name: "Light Sweep", category: "Cinematic", description: "A soft beam of light wipes in the next clip.", duration: 1.2 },
  { id: "film-burn", name: "Film Burn", category: "Cinematic", description: "Warm projector burns flare up to hide the change.", duration: 1.4 },
  { id: "brush-stroke", name: "Brush Strokes", category: "Cinematic", description: "Broad brush strokes paint in the next clip.", duration: 1.4 },
  { id: "ink-spread", name: "Ink Spread", category: "Cinematic", description: "Soft ink blots spread out from the centre.", duration: 1.4 },
  { id: "slat-reveal", name: "Slanted Slats", category: "Cinematic", description: "Angled strips slide open one after another.", duration: 1.2 },
  { id: "diagonal-split", name: "Diagonal Split", category: "Cinematic", description: "The shot splits apart to show the next one behind.", duration: 1.1 },
  { id: "cube-3d", name: "3D Cube", category: "Cinematic", description: "Both clips turn on the sides of a cube.", duration: 1.2 },
  { id: "spin-zoom", name: "Spin Zoom", category: "Cinematic", description: "Spin and zoom out of one shot and into the next.", duration: 0.9 },
  { id: "color-curtains", name: "Color Curtains", category: "Cinematic", description: "Bright colour bars sweep across the cut.", duration: 1.3 },
  { id: "hard-cut", name: "Hard Cut", category: "Essential", description: "Immediate cut between clips." },
  { id: "cross-dissolve", name: "Cross Dissolve", category: "Essential", description: "Blend the outgoing and incoming clips." },
  { id: "fade-black", name: "Fade to Black", category: "Essential", description: "Dip through black at the cut." },
  { id: "fade-white", name: "Fade to White", category: "Essential", description: "Dip through white at the cut." },
  { id: "match-cut", name: "Match Cut", category: "Essential", description: "A clean cut for visually matched shots." },
  { id: "j-l-cut", name: "J-Cut / L-Cut", category: "Essential", description: "Overlap clip audio with a selectable lead or tail." },
  { id: "whip-pan", name: "Whip Pan", category: "Directional", description: "Sweep between clips with a fast pan." },
  { id: "zoom-blur", name: "Zoom Blur", category: "Directional", description: "Push through a short zoom blur." },
  { id: "push", name: "Push", category: "Directional", description: "Push the next clip into frame." },
  { id: "slide", name: "Slide", category: "Directional", description: "Slide the next clip over the outgoing clip." },
  { id: "camera-fly-through", name: "Camera Fly-through", category: "Directional", description: "Fly forward into the next clip." },
  { id: "shape-wipe", name: "Shape Wipe", category: "Geometric", description: "Reveal the next clip through a growing circle." },
  { id: "mask-reveal", name: "Mask Reveal", category: "Geometric", description: "Reveal the next clip with a diagonal mask." },
  { id: "morph", name: "Morph", category: "Geometric", description: "Blend shots with a subtle scale morph." },
  { id: "glitch", name: "Glitch", category: "Creative", description: "Break the cut into shifting digital bands." },
  { id: "flash", name: "Flash", category: "Creative", description: "Burst to white as the next clip arrives." },
  { id: "light-leak", name: "Light Leak", category: "Creative", description: "Blend through a warm light leak." },
  { id: "rgb-split", name: "RGB Split", category: "Creative", description: "Separate color channels around the cut." },
  { id: "particle-dissolve", name: "Particle Dissolve", category: "Creative", description: "Reveal the next clip in scattered tiles." },
  { id: "logo-stinger", name: "Logo Stinger", category: "Creative", description: "Bridge the cut with the SpeakyTrans mark." },
];

export const TRANSITION_MIN_DURATION = 0.2;
export const TRANSITION_MAX_DURATION = 3;
export const TRANSITION_DEFAULT_DURATION = 0.6;

export function getTransitionForJoin(
  transitions: VideoTransition[],
  fromSegmentId: string,
  toSegmentId: string,
): VideoTransition | undefined {
  return transitions.find((item) => item.fromSegmentId === fromSegmentId && item.toSegmentId === toSegmentId);
}

export function getTransitionDurationForJoin(
  transitions: VideoTransition[],
  fromSegment: VideoSegment,
  toSegment: VideoSegment,
): number {
  const transition = getTransitionForJoin(transitions, fromSegment.id, toSegment.id);
  if (!transition || transition.type === "hard-cut" || transition.type === "match-cut") return 0;
  return Math.min(TRANSITION_MAX_DURATION, Math.max(TRANSITION_MIN_DURATION, transition.duration),
    (fromSegment.end - fromSegment.start) / 2, (toSegment.end - toSegment.start) / 2);
}

export function findActiveTransition(
  segments: VideoSegment[],
  transitions: VideoTransition[],
  time: number,
): { transition: VideoTransition; from: VideoSegment; to: VideoSegment; progress: number } | null {
  const ordered = [...segments].sort((a, b) => a.start - b.start);
  for (let index = 0; index < ordered.length - 1; index += 1) {
    const from = ordered[index];
    const to = ordered[index + 1];
    const transition = getTransitionForJoin(transitions, from.id, to.id);
    if (!transition) continue;
    if (transition.type === "hard-cut" || transition.type === "match-cut") {
      if (Math.abs(time - from.end) < 0.025) return { transition, from, to, progress: 0.5 };
      continue;
    }
    const duration = getTransitionDurationForJoin(transitions, from, to);
    const start = from.end - duration;
    if (time >= start && time < from.end) {
      return { transition, from, to, progress: Math.max(0, Math.min(1, (time - start) / duration)) };
    }
  }
  return null;
}

type TransitionFrameSource = HTMLVideoElement | HTMLCanvasElement;

function getFrameSize(source: TransitionFrameSource) {
  return source instanceof HTMLVideoElement
    ? { width: source.videoWidth, height: source.videoHeight, ready: source.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA }
    : { width: source.width, height: source.height, ready: source.width > 0 && source.height > 0 };
}

function drawCover(context: CanvasRenderingContext2D, video: TransitionFrameSource, width: number, height: number, scale = 1) {
  const size = getFrameSize(video);
  if (!size.ready || !size.width || !size.height) return;
  const fit = Math.max(width / size.width, height / size.height) * scale;
  const drawWidth = size.width * fit;
  const drawHeight = size.height * fit;
  context.drawImage(video, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

function drawImageLayer(
  context: CanvasRenderingContext2D,
  video: TransitionFrameSource,
  width: number,
  height: number,
  alpha = 1,
  scale = 1,
  offsetX = 0,
  offsetY = 0,
) {
  context.globalAlpha = alpha;
  context.save();
  context.translate(width / 2 + offsetX, height / 2 + offsetY);
  context.scale(scale, scale);
  const size = getFrameSize(video);
  if (size.ready && size.width && size.height) {
    const fit = Math.max(width / size.width, height / size.height);
    const drawWidth = size.width * fit;
    const drawHeight = size.height * fit;
    context.drawImage(video, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
  }
  context.restore();
  context.globalAlpha = 1;
}

export function drawVideoTransition(
  context: CanvasRenderingContext2D,
  outgoing: TransitionFrameSource,
  incoming: TransitionFrameSource,
  type: VideoTransitionId,
  progress: number,
  width: number,
  height: number,
) {
  const p = Math.max(0, Math.min(1, progress));
  const ease = p * p * (3 - 2 * p);
  context.clearRect(0, 0, width, height);
  context.fillStyle = "#101014";
  context.fillRect(0, 0, width, height);

  if (isCinematicTransition(type)) {
    // The clip's own filter must not also change the panels, light and particles.
    const { filter } = context;
    context.save();
    context.filter = "none";
    const paintWith = (source: TransitionFrameSource) => (target: CanvasRenderingContext2D) => {
      target.filter = filter;
      drawCover(target, source, width, height);
      target.filter = "none";
    };
    drawCinematicTransition(context, type, p, width, height, paintWith(outgoing), paintWith(incoming));
    context.restore();
    return;
  }
  if (type === "hard-cut" || type === "match-cut") {
    drawCover(context, p < 0.5 ? outgoing : incoming, width, height);
    return;
  }
  if (type === "fade-black" || type === "fade-white") {
    drawCover(context, p < 0.5 ? outgoing : incoming, width, height);
    const alpha = p < 0.5 ? p * 2 : (1 - p) * 2;
    context.globalAlpha = Math.max(0, alpha);
    context.fillStyle = type === "fade-black" ? "#000" : "#fff";
    context.fillRect(0, 0, width, height);
    context.globalAlpha = 1;
    return;
  }
  if (type === "push" || type === "slide" || type === "whip-pan") {
    const travel = type === "whip-pan" ? width * 1.15 : width;
    const outgoingX = -travel * ease;
    const incomingX = travel * (1 - ease);
    drawImageLayer(context, outgoing, width, height, 1, type === "whip-pan" ? 1.12 : 1, outgoingX, 0);
    if (type === "push") drawImageLayer(context, incoming, width, height, 1, 1, incomingX, 0);
    else {
      context.save();
      context.beginPath();
      context.rect(Math.max(0, incomingX), 0, width, height);
      context.clip();
      drawImageLayer(context, incoming, width, height);
      context.restore();
    }
    if (type === "whip-pan") {
      const gradient = context.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(0, "rgba(255,255,255,0)");
      gradient.addColorStop(0.5, `rgba(255,255,255,${Math.sin(p * Math.PI) * 0.22})`);
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    }
    return;
  }
  if (type === "shape-wipe") {
    drawCover(context, outgoing, width, height);
    context.save();
    context.beginPath();
    context.arc(width / 2, height / 2, Math.hypot(width, height) * ease, 0, Math.PI * 2);
    context.clip();
    drawCover(context, incoming, width, height);
    context.restore();
    return;
  }
  if (type === "mask-reveal") {
    drawCover(context, outgoing, width, height);
    context.save();
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(width * ease, 0);
    context.lineTo(width * ease + height * 0.7, height);
    context.lineTo(0, height);
    context.closePath();
    context.clip();
    drawCover(context, incoming, width, height);
    context.restore();
    return;
  }
  if (type === "glitch") {
    drawCover(context, p < 0.5 ? outgoing : incoming, width, height);
    const bands = 12;
    for (let index = 0; index < bands; index += 1) {
      const seed = (index * 37 + Math.floor(p * 19) * 13) % 17;
      const y = index * height / bands;
      const bandHeight = Math.ceil(height / bands);
      const shift = (seed - 8) * width * 0.012 * Math.sin(Math.PI * p);
      context.save();
      context.beginPath();
      context.rect(0, y, width, bandHeight);
      context.clip();
      drawCover(context, p < 0.5 ? incoming : outgoing, width, height);
      context.globalCompositeOperation = "screen";
      drawImageLayer(context, incoming, width, height, 0.28, 1, shift, 0);
      context.restore();
    }
    return;
  }
  if (type === "particle-dissolve") {
    const columns = 12;
    const rows = 8;
    const cellWidth = width / columns;
    const cellHeight = height / rows;
    drawCover(context, outgoing, width, height);
    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const noise = ((column * 73 + row * 151 + column * row * 29) % 997) / 997;
        if (noise > p) continue;
        context.save();
        context.beginPath();
        context.rect(Math.floor(column * cellWidth), Math.floor(row * cellHeight),
          Math.ceil(cellWidth), Math.ceil(cellHeight));
        context.clip();
        drawCover(context, incoming, width, height);
        context.restore();
      }
    }
    return;
  }

  const zoom = type === "camera-fly-through" ? 1 + (p < 0.5 ? p : 1 - p) * 0.8
    : type === "zoom-blur" ? 1 + (p < 0.5 ? p : 1 - p) * 0.35
      : type === "morph" ? (p < 0.5 ? 1 + ease * 0.08 : 1.08 - ease * 0.08) : 1;
  if (type === "zoom-blur") {
    context.save();
    context.filter = `blur(${Math.sin(p * Math.PI) * Math.min(width, height) * 0.025}px)`;
    drawImageLayer(context, outgoing, width, height, 1 - ease, zoom);
    drawImageLayer(context, incoming, width, height, ease, zoom);
    context.restore();
  } else {
    drawImageLayer(context, outgoing, width, height, 1 - ease, zoom);
    drawImageLayer(context, incoming, width, height, ease, zoom);
  }

  if (type === "flash") {
    context.fillStyle = `rgba(255,255,255,${Math.max(0, 1 - Math.abs(p - 0.5) * 2) * 0.82})`;
    context.fillRect(0, 0, width, height);
  } else if (type === "light-leak") {
    const glow = context.createRadialGradient(width * (p < 0.5 ? 0.1 + p : 0.9 - p), height * 0.45, 0, width / 2, height / 2, width * 0.8);
    glow.addColorStop(0, `rgba(255,190,92,${Math.sin(p * Math.PI) * 0.8})`);
    glow.addColorStop(1, "rgba(255,100,30,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, width, height);
  } else if (type === "rgb-split") {
    context.globalCompositeOperation = "screen";
    drawImageLayer(context, incoming, width, height, Math.sin(p * Math.PI) * 0.28, 1, -width * 0.018, 0);
    drawImageLayer(context, incoming, width, height, Math.sin(p * Math.PI) * 0.28, 1, width * 0.018, 0);
    context.globalCompositeOperation = "source-over";
  } else if (type === "logo-stinger") {
    const alpha = Math.max(0, 1 - Math.abs(p - 0.5) * 2);
    context.fillStyle = `rgba(15,13,22,${alpha * 0.72})`;
    context.fillRect(0, 0, width, height);
    context.save();
    context.globalAlpha = alpha;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = "#fff";
    context.font = `700 ${Math.max(24, Math.min(width, height) * 0.11)}px Manrope, sans-serif`;
    context.shadowColor = "rgba(130,104,230,.8)";
    context.shadowBlur = Math.min(width, height) * 0.08;
    context.fillText("SpeakyTrans", width / 2, height / 2);
    context.restore();
  }
}
