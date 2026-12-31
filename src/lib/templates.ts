import type {
  CaptionCustomization, CaptionStyle, SceneId, ScenePlacement, VideoAspectRatio, VideoEffectId, VideoFilter, VideoSegment,
  VideoTransition, VideoTransitionId, VisualOverlay, VoiceoverClip,
} from "../types";
import type { MusicStyle } from "./generateMusic";
import { createId } from "./timeline";

export const templateCategories = ["All", "Social", "Travel", "Business", "Memories", "Talking"] as const;
export type TemplateCategory = (typeof templateCategories)[number];

/** Where a text sits: across clip spots, or a few seconds at the start or end of one full-length video. */
type TextTiming = { slot: number; until?: number } | { edge: "start" | "end"; delay?: number; seconds: number };

export type TemplateText = {
  id: string;
  label: string;
  value: string;
  timing: TextTiming;
  look: Pick<VisualOverlay, "font" | "fontSize" | "color" | "style" | "animation" | "alignment" | "positionX" | "positionY">
    & { scene?: SceneId; placement?: ScenePlacement };
};

type TemplateBase = {
  id: string;
  name: string;
  category: Exclude<TemplateCategory, "All">;
  description: string;
  aspect: Exclude<VideoAspectRatio, "auto">;
  filter: VideoFilter;
  effects: VideoEffectId[];
  texts: TemplateText[];
  music: { style: MusicStyle; volume: number } | null;
  /** Colours of the sample footage in the preview. */
  palette: [string, string, string][];
  /** The moment shown while the preview isn't playing. */
  poster: number;
};

/** Short clips cut to the beat. Every spot takes a video or a photo. */
export type MontageTemplate = TemplateBase & {
  kind: "montage";
  /** `beats` is how long each spot plays; `transition` leads into the next one. */
  slots: { beats: number; transition?: VideoTransitionId }[];
  transitionBeats: number;
};

/** One full-length video that gets titles, captions and a look. */
export type TalkTemplate = TemplateBase & {
  kind: "talk";
  captions: { style: CaptionStyle; customization: Partial<CaptionCustomization> };
  bilingual: boolean;
};

export type VideoTemplate = MontageTemplate | TalkTemplate;

export const MUSIC_BPM: Record<MusicStyle, number> = { upbeat: 120, energetic: 128, chill: 90, soft: 75, cinematic: 80 };

export const templates: VideoTemplate[] = [
  {
    id: "beat-drop", kind: "montage", name: "Beat Drop", category: "Social", aspect: "9:16",
    description: "Eight fast cuts on the beat with flashes and glitches.",
    filter: "none", effects: [], music: { style: "energetic", volume: 0.8 }, transitionBeats: 0.5, poster: 1.1,
    slots: [
      { beats: 4, transition: "flash" }, { beats: 2, transition: "zoom-blur" }, { beats: 2, transition: "glitch" },
      { beats: 2, transition: "whip-pan" }, { beats: 2, transition: "rgb-split" }, { beats: 2, transition: "zoom-blur" },
      { beats: 2, transition: "flash" }, { beats: 4 },
    ],
    texts: [
      { id: "hook", label: "Opening text", value: "WAIT FOR IT", timing: { slot: 0 }, look: { font: "anton", fontSize: 6, color: "#ffffff", style: "title", animation: "pop", positionX: 50, positionY: 48 } },
      { id: "end", label: "Closing text", value: "FOLLOW FOR MORE", timing: { slot: 7 }, look: { font: "anton", fontSize: 5, color: "#ffe14d", style: "title", animation: "pop", positionX: 50, positionY: 50 } },
    ],
    palette: [["#2b0a57", "#e0389b", "#ffd166"], ["#04263f", "#0fa3b1", "#f7f3c6"], ["#3a0320", "#ff4d4d", "#ffd9a0"], ["#0b1d51", "#725cad", "#8ccdeb"]],
  },
  {
    id: "travel-reel", kind: "montage", name: "Travel Reel", category: "Travel", aspect: "9:16",
    description: "A sunlit opening title, then your best six moments.",
    filter: "warm", effects: [], music: { style: "chill", volume: 0.75 }, transitionBeats: 1, poster: 2.2,
    slots: [
      { beats: 6, transition: "light-leak" }, { beats: 4, transition: "whip-pan" }, { beats: 4, transition: "film-burn" },
      { beats: 4, transition: "slide" }, { beats: 4, transition: "light-leak" }, { beats: 6 },
    ],
    texts: [
      { id: "place", label: "Place", value: "LISBON", timing: { slot: 0 }, look: { scene: "light-rays", placement: "intro", font: "bebas-neue", fontSize: 10, color: "#ffffff", positionX: 50, positionY: 50 } },
      { id: "note", label: "Short note", value: "somewhere worth remembering", timing: { slot: 1, until: 2 }, look: { font: "caveat", fontSize: 4.5, color: "#fff4d6", style: "title", animation: "fade", positionX: 50, positionY: 80 } },
      { id: "end", label: "Closing text", value: "Until next time", timing: { slot: 5 }, look: { font: "pacifico", fontSize: 4.5, color: "#ffffff", style: "title", animation: "fade", positionX: 50, positionY: 50 } },
    ],
    palette: [["#f6a15b", "#e85d75", "#fff0c5"], ["#5bc0de", "#1f6f8b", "#fdf6d8"], ["#f7c873", "#b5651d", "#fff7e0"], ["#7cc6a4", "#2e6f57", "#fdf3c4"]],
  },
  {
    id: "product-launch", kind: "montage", name: "Product Launch", category: "Business", aspect: "4:5",
    description: "Name, two selling points and a clear call to action.",
    filter: "none", effects: [], music: { style: "upbeat", volume: 0.7 }, transitionBeats: 1, poster: 1.6,
    slots: [{ beats: 6, transition: "push" }, { beats: 6, transition: "slide" }, { beats: 6, transition: "color-curtains" }, { beats: 8 }],
    texts: [
      { id: "name", label: "Product name", value: "Meet Aero", timing: { slot: 0 }, look: { font: "montserrat", fontSize: 6.5, color: "#ffffff", style: "title", animation: "slide-up", positionX: 50, positionY: 50 } },
      { id: "point1", label: "Selling point 1", value: "Lighter than ever", timing: { slot: 1 }, look: { font: "montserrat", fontSize: 4.5, color: "#ffffff", style: "lower-third", animation: "slide-up", alignment: "left", positionX: 9, positionY: 82 } },
      { id: "point2", label: "Selling point 2", value: "All-day battery", timing: { slot: 2 }, look: { font: "montserrat", fontSize: 4.5, color: "#ffffff", style: "lower-third", animation: "slide-up", alignment: "left", positionX: 9, positionY: 82 } },
      { id: "cta", label: "Call to action", value: "ORDER TODAY", timing: { slot: 3 }, look: { scene: "bold-bars", placement: "outro", font: "archivo-black", fontSize: 8, color: "#ffffff", positionX: 50, positionY: 50 } },
    ],
    palette: [["#dfe7ec", "#8fa7b3", "#ffffff"], ["#f1e4d8", "#c79a78", "#fffaf4"], ["#dbe5dd", "#7c9a86", "#ffffff"]],
  },
  {
    id: "photo-memories", kind: "montage", name: "Photo Memories", category: "Memories", aspect: "9:16",
    description: "Gentle fades and handwriting. Made for photos.",
    filter: "warm", effects: ["vignette"], music: { style: "soft", volume: 0.8 }, transitionBeats: 1, poster: 1.8,
    slots: [
      { beats: 4, transition: "cross-dissolve" }, { beats: 4, transition: "sparkle-wipe" }, { beats: 4, transition: "cross-dissolve" },
      { beats: 4, transition: "light-sweep" }, { beats: 4, transition: "cross-dissolve" }, { beats: 5 },
    ],
    texts: [
      { id: "title", label: "Title", value: "Our little story", timing: { slot: 0 }, look: { font: "great-vibes", fontSize: 6, color: "#fff7ea", style: "title", animation: "fade", positionX: 50, positionY: 50 } },
      { id: "date", label: "Date or names", value: "Summer 2026", timing: { slot: 2, until: 3 }, look: { font: "cormorant-garamond", fontSize: 4, color: "#ffffff", style: "title", animation: "fade", positionX: 50, positionY: 82 } },
      { id: "end", label: "Closing text", value: "Forever grateful", timing: { slot: 5 }, look: { font: "great-vibes", fontSize: 5.5, color: "#fff7ea", style: "title", animation: "fade", positionX: 50, positionY: 50 } },
    ],
    palette: [["#e8c9b0", "#a86f5c", "#fff3e4"], ["#d9c7dd", "#86688f", "#fff5f0"], ["#c8d3b8", "#75835f", "#fff8e2"]],
  },
  {
    id: "holiday-celebration", kind: "montage", name: "Holiday Celebration", category: "Memories", aspect: "9:16",
    description: "Gold stars, trees and sparkles for the festive season.",
    filter: "none", effects: [], music: { style: "upbeat", volume: 0.75 }, transitionBeats: 2, poster: 2.4,
    slots: [
      { beats: 7, transition: "gold-ornaments" }, { beats: 5, transition: "sparkle-wipe" }, { beats: 5, transition: "gold-ornaments" },
      { beats: 5, transition: "sparkle-wipe" }, { beats: 7 },
    ],
    texts: [
      { id: "title", label: "Title", value: "HAPPY HOLIDAYS", timing: { slot: 0 }, look: { scene: "gold-celebration", placement: "intro", font: "abril-fatface", fontSize: 6, color: "#ffffff", positionX: 50, positionY: 50 } },
      { id: "name", label: "Names", value: "From all of us", timing: { slot: 1, until: 2 }, look: { font: "dancing-script", fontSize: 5, color: "#ffe9a8", style: "title", animation: "pop", positionX: 50, positionY: 80 } },
      { id: "end", label: "Closing text", value: "See you next year", timing: { slot: 4 }, look: { font: "dancing-script", fontSize: 5, color: "#ffffff", style: "title", animation: "fade", positionX: 50, positionY: 50 } },
    ],
    palette: [["#5b1a3a", "#c4527a", "#ffe9a8"], ["#24304f", "#6f86c9", "#fff2c2"], ["#4a2a12", "#c98a3d", "#fff0cf"]],
  },
  {
    id: "cinematic-story", kind: "montage", name: "Cinematic Story", category: "Travel", aspect: "16:9",
    description: "A film-style title with slow fades and grain.",
    filter: "cool", effects: ["film-grain", "vignette"], music: { style: "cinematic", volume: 0.8 }, transitionBeats: 1, poster: 2.6,
    slots: [
      { beats: 7, transition: "fade-black" }, { beats: 5, transition: "cross-dissolve" }, { beats: 5, transition: "fade-black" },
      { beats: 5, transition: "cross-dissolve" }, { beats: 6 },
    ],
    texts: [
      { id: "title", label: "Film title", value: "THE LONG WAY HOME", timing: { slot: 0 }, look: { scene: "cinema", placement: "intro", font: "cinzel", fontSize: 9, color: "#ffffff", positionX: 50, positionY: 50 } },
      { id: "line", label: "Opening line", value: "Some roads are worth it.", timing: { slot: 1 }, look: { font: "playfair-display", fontSize: 4.5, color: "#f4efe2", style: "title", animation: "fade", positionX: 50, positionY: 80 } },
      { id: "end", label: "Closing text", value: "A film by you", timing: { slot: 4 }, look: { font: "cinzel", fontSize: 5, color: "#ffffff", style: "title", animation: "fade", positionX: 50, positionY: 50 } },
    ],
    palette: [["#2a3f54", "#0f1b28", "#d9c7a0"], ["#4b5d52", "#1c2822", "#e6d9b8"], ["#59465a", "#221a2b", "#f0cfa8"]],
  },
  {
    id: "bilingual-captions", kind: "talk", name: "Bilingual Captions", category: "Talking", aspect: "9:16",
    description: "What you say on top, the translation underneath.",
    filter: "none", effects: [], music: null, bilingual: true, poster: 1.7,
    captions: { style: "classic", customization: { font: "poppins", secondaryColor: "#7df0c8", activeHighlight: "fill" } },
    texts: [
      { id: "hook", label: "Opening text", value: "Watch in two languages", timing: { edge: "start", seconds: 3 }, look: { font: "poppins", fontSize: 3.8, color: "#ffffff", style: "title", animation: "slide-up", positionX: 50, positionY: 16 } },
    ],
    palette: [["#5a4fcf", "#251d5e", "#cfc8ff"]],
  },
  {
    id: "podcast-clip", kind: "talk", name: "Podcast Clip", category: "Talking", aspect: "9:16",
    description: "A hook, a name tag and bold captions for your best quote.",
    filter: "none", effects: [], music: { style: "chill", volume: 0.12 }, bilingual: false, poster: 2,
    captions: { style: "highlight", customization: { font: "anton", secondaryColor: "#ffe14d", revealAnimation: "pop", backgroundMode: "none", strokeWidth: 4 } },
    texts: [
      { id: "hook", label: "Hook", value: "NOBODY TELLS YOU THIS", timing: { edge: "start", seconds: 4 }, look: { font: "anton", fontSize: 4.6, color: "#ffffff", style: "title", animation: "pop", positionX: 50, positionY: 16 } },
      { id: "name", label: "Speaker", value: "Sam Rivera, Host", timing: { edge: "start", delay: 1, seconds: 5 }, look: { font: "poppins", fontSize: 2.6, color: "#ffe14d", style: "lower-third", animation: "slide-up", alignment: "left", positionX: 9, positionY: 60 } },
      { id: "end", label: "Closing text", value: "Full episode in bio", timing: { edge: "end", seconds: 3 }, look: { font: "poppins", fontSize: 3.4, color: "#ffffff", style: "standard", animation: "fade", positionX: 50, positionY: 16 } },
    ],
    palette: [["#3b2430", "#150d14", "#e2a06f"]],
  },
  {
    id: "tutorial", kind: "talk", name: "Tutorial", category: "Talking", aspect: "16:9",
    description: "Animated intro and outro with clean, readable subtitles.",
    filter: "none", effects: [], music: { style: "soft", volume: 0.1 }, bilingual: false, poster: 2.2,
    captions: { style: "minimal", customization: { font: "dm-sans" } },
    texts: [
      { id: "title", label: "Title", value: "HOW IT WORKS", timing: { edge: "start", seconds: 4 }, look: { scene: "glass-panels", placement: "intro", font: "league-spartan", fontSize: 9, color: "#ffffff", positionX: 50, positionY: 48 } },
      { id: "topic", label: "Topic", value: "Step by step", timing: { edge: "start", delay: 4.5, seconds: 4 }, look: { font: "dm-sans", fontSize: 4, color: "#9ad7ff", style: "lower-third", animation: "slide-up", alignment: "left", positionX: 6, positionY: 14 } },
      { id: "end", label: "Closing text", value: "THANKS FOR WATCHING", timing: { edge: "end", seconds: 4 }, look: { scene: "glass-panels", placement: "outro", font: "league-spartan", fontSize: 8, color: "#ffffff", positionX: 50, positionY: 48 } },
    ],
    palette: [["#cfe3f1", "#5e8fb0", "#ffffff"]],
  },
];

/** Overlays added by a template carry this prefix, so applying another one replaces them. */
export const TEMPLATE_OVERLAY_PREFIX = "template-";

export type TemplateSpot = { start: number; end: number };

/** Where each clip spot sits on the timeline. The next spot starts showing on a beat, while the last one is still leaving. */
export function getTemplateSpots(template: MontageTemplate): { spots: TemplateSpot[]; overlap: number } {
  const beat = 60 / MUSIC_BPM[template.music?.style ?? "upbeat"];
  const overlap = template.transitionBeats * beat;
  let start = 0;
  const spots = template.slots.map((slot, index) => {
    const end = start + slot.beats * beat + (index < template.slots.length - 1 ? overlap : 0);
    const spot = { start, end };
    start = end;
    return spot;
  });
  return { spots, overlap };
}

/** How long the finished montage plays, once overlapping transitions are counted once. */
export function getMontageDuration(template: MontageTemplate): number {
  const { spots, overlap } = getTemplateSpots(template);
  return spots[spots.length - 1].end - overlap * (spots.length - 1);
}

function createOverlay(text: TemplateText, value: string, start: number, end: number): VisualOverlay {
  const { scene, placement, ...look } = text.look;
  return {
    id: `${TEMPLATE_OVERLAY_PREFIX}${createId()}`,
    ...(scene ? { kind: "scene" as const, scene, placement } : { kind: "text" as const }),
    ...look, text: value.trim(), start, end,
  };
}

const getValue = (text: TemplateText, values: Record<string, string>) => values[text.id] ?? text.value;

/** Everything a montage needs on the timeline. `parts` says where each spot's footage sits in the joined file. */
export function buildMontage(template: MontageTemplate, values: Record<string, string>, parts: { start: number; duration: number }[]) {
  const { spots, overlap } = getTemplateSpots(template);
  const segments: VideoSegment[] = spots.map((spot, index) => {
    // Start just inside the footage so rounding can't show the last frame of the clip before it.
    const offset = parts[index].start + 0.002;
    return { id: createId(), ...spot, offset, sourceMin: offset, sourceMax: parts[index].start + parts[index].duration };
  });
  const transitions: VideoTransition[] = template.slots.slice(0, -1).flatMap((slot, index) => (slot.transition ? [{
    id: createId(), fromSegmentId: segments[index].id, toSegmentId: segments[index + 1].id, type: slot.transition, duration: overlap,
  }] : []));
  const overlays = template.texts.flatMap((text) => {
    const value = getValue(text, values);
    if (!("slot" in text.timing) || (!value.trim() && !text.look.scene)) return [];
    return [createOverlay(text, value, spots[text.timing.slot].start, spots[text.timing.until ?? text.timing.slot].end)];
  });
  // Playback skips the start of a clip that already showed during its transition. Skipping the same part of the
  // music track keeps the song running evenly.
  const musicClips: VoiceoverClip[] = spots.map((spot, index) => {
    const start = spot.start + (index ? overlap : 0);
    return { id: createId(), start, offset: start - index * overlap, duration: spot.end - start };
  });
  return { segments, transitions, overlays, musicClips, duration: spots[spots.length - 1].end };
}

/** Titles for a full-length video, placed between its first and last kept moment. */
export function buildTalkOverlays(template: TalkTemplate, values: Record<string, string>, first: number, last: number): VisualOverlay[] {
  const length = last - first;
  return template.texts.flatMap((text) => {
    const value = getValue(text, values);
    if (!("edge" in text.timing) || (!value.trim() && !text.look.scene)) return [];
    const { edge, delay = 0, seconds } = text.timing;
    // Short videos get shorter titles, and the opening never runs into the ending.
    const room = edge === "start" ? length * (template.texts.some((item) => "edge" in item.timing && item.timing.edge === "end") ? 0.6 : 1) : length * 0.4;
    const start = edge === "start" ? first + delay : Math.max(first, last - Math.min(seconds, room));
    const end = edge === "start" ? Math.min(start + seconds, first + room) : last;
    return end - start >= 0.8 ? [createOverlay(text, value, start, end)] : [];
  });
}
