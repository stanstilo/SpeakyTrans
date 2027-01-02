import { SCENES } from "./cinematicLooks";
import { VIDEO_EFFECTS } from "./videoEffects";
import { VIDEO_TRANSITIONS } from "./videoTransitions";

/** The editor's tabs, and the groups inside each one. Every control lives in exactly one group. */
export const EDITOR_TABS = [
  { id: "tools", label: "All tools", groups: [] },
  { id: "captions", label: "Captions", groups: [
    { id: "create", label: "Create" }, { id: "edit", label: "Edit & translate" }, { id: "style", label: "Style" },
  ] },
  { id: "effects", label: "Effects", groups: [
    { id: "filters", label: "Filters" }, { id: "gallery", label: "Visual effects" }, { id: "color", label: "Color" },
    { id: "motion", label: "Crop & motion" }, { id: "background", label: "Background" }, { id: "more", label: "Transitions & audio" },
  ] },
  { id: "audio", label: "Audio", groups: [
    { id: "record", label: "Record & add" }, { id: "sounds", label: "Music & sounds" }, { id: "mixer", label: "Mixer" },
    { id: "processing", label: "Processing" }, { id: "voice", label: "AI voice" },
  ] },
  { id: "overlays", label: "Overlays", groups: [
    { id: "all", label: "Add & edit" }, { id: "text", label: "Text" }, { id: "pictures", label: "Timed images" }, { id: "scenes", label: "Intro & outro" },
  ] },
  { id: "media", label: "Media", groups: [
    { id: "library", label: "Library" }, { id: "ai", label: "Create with AI" },
  ] },
  { id: "ai", label: "AI tools", groups: [
    { id: "characters", label: "AI characters" }, { id: "edit", label: "Edit assistant" }, { id: "insights", label: "Insights" },
  ] },
  { id: "settings", label: "Settings", groups: [] },
] as const;

export type EditorTab = (typeof EDITOR_TABS)[number]["id"];
/** Places outside the editor panel. */
export type ToolAction = "recorder" | "transitions" | "my-videos" | "templates" | "export" | "help";
export type ToolTarget = { tab: EditorTab; group?: string; anchor?: string } | { action: ToolAction };

export const TOOL_CATEGORIES = ["Effects", "Audio", "Recorder", "Overlays", "Media & library", "Captions", "AI tools", "Settings"] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export type Tool = {
  name: string;
  category: ToolCategory;
  section: string;
  /** Other names people search for. */
  keywords?: string;
  target: ToolTarget;
  /** Single looks are listed only when searched for, so the full list stays short. */
  searchOnly?: boolean;
};

export const TOOLS: Tool[] = [
  { name: "Quick filters", category: "Effects", section: "Visual effects", keywords: "warm mono cool look mood", target: { tab: "effects", group: "filters" } },
  { name: "Visual effects gallery", category: "Effects", section: "Visual effects", keywords: "stylize retro blur distortion", target: { tab: "effects", group: "gallery" } },
  { name: "Color correction", category: "Effects", section: "Visual effects", keywords: "brightness exposure contrast saturation temperature tint white balance wheels curves scopes grade", target: { tab: "effects", group: "color" } },
  { name: "LUTs", category: "Effects", section: "Visual effects", keywords: "cube look-up table", target: { tab: "effects", group: "color", anchor: "tool-lut" } },
  { name: "Crop", category: "Effects", section: "Visual effects", keywords: "zoom resize reframe position", target: { tab: "effects", group: "motion", anchor: "tool-crop" } },
  { name: "Speed", category: "Effects", section: "Visual effects", keywords: "slow motion fast", target: { tab: "effects", group: "motion", anchor: "tool-speed" } },
  { name: "3D motion", category: "Effects", section: "Visual effects", keywords: "animation keyframes pan tilt rotate stabilization", target: { tab: "effects", group: "motion", anchor: "tool-motion" } },
  { name: "Background removal", category: "Effects", section: "Visual effects", keywords: "green screen chroma key cut out replace background image", target: { tab: "effects", group: "background" } },
  { name: "Transitions", category: "Effects", section: "Visual effects", keywords: "cut wipe dissolve", target: { action: "transitions" } },

  { name: "Voice recorder", category: "Audio", section: "Recording", keywords: "voiceover narration microphone mic", target: { tab: "audio", group: "record", anchor: "tool-voice-recorder" } },
  { name: "Upload voice", category: "Audio", section: "Recording", keywords: "add voiceover file narration audio transcript", target: { tab: "audio", group: "record", anchor: "tool-voice-recorder" } },
  { name: "Extract video audio", category: "Audio", section: "Recording", keywords: "detach separate merge download audio", target: { tab: "audio", group: "record", anchor: "tool-extract-audio" } },
  { name: "Background music", category: "Audio", section: "Music & sounds", keywords: "song track", target: { tab: "audio", group: "sounds", anchor: "tool-music" } },
  { name: "Sound effects", category: "Audio", section: "Music & sounds", keywords: "sfx whoosh chime click impact", target: { tab: "audio", group: "sounds", anchor: "tool-sound-effects" } },
  { name: "Volume mixer", category: "Audio", section: "Mixing", keywords: "gain level mute source voiceover music master", target: { tab: "audio", group: "mixer" } },
  { name: "Noise reduction", category: "Audio", section: "Audio effects", keywords: "noise suppression clean background noise denoise enhancer", target: { tab: "audio", group: "processing", anchor: "tool-noise" } },
  { name: "Audio ducking", category: "Audio", section: "Audio effects", keywords: "lower music under dialogue", target: { tab: "audio", group: "processing", anchor: "tool-ducking" } },
  { name: "AI voices", category: "Audio", section: "Audio effects", keywords: "voice changer clone dub text to speech elevenlabs azure", target: { tab: "audio", group: "voice" } },

  { name: "Start, pause and stop recording", category: "Recorder", section: "Controls", keywords: "record video", target: { action: "recorder" } },
  { name: "Camera, screen, or both", category: "Recorder", section: "Capture modes", keywords: "webcam window full screen display source", target: { action: "recorder" } },
  { name: "Recording format", category: "Recorder", section: "Output options", keywords: "mp4 webm file type", target: { action: "recorder" } },

  { name: "Text and titles", category: "Overlays", section: "Visual overlays", keywords: "lower third callout emphasis font", target: { tab: "overlays", group: "text" } },
  { name: "Images", category: "Overlays", section: "Visual overlays", keywords: "logo watermark sticker picture photo", target: { tab: "overlays", group: "all", anchor: "tool-add-overlay" } },
  { name: "Images timed to words", category: "Overlays", section: "Visual overlays", keywords: "transcript picture", target: { tab: "overlays", group: "pictures" } },
  { name: "Intro and outro scenes", category: "Overlays", section: "Visual overlays", keywords: "opening ending title animation", target: { tab: "overlays", group: "scenes" } },
  { name: "Video on top of video", category: "Overlays", section: "Picture-in-picture", keywords: "pip b-roll", target: { tab: "overlays", group: "all", anchor: "tool-add-overlay" } },
  { name: "Edit or delete overlays", category: "Overlays", section: "Layers", keywords: "layer position timing", target: { tab: "overlays", group: "all", anchor: "tool-overlay-list" } },

  { name: "Upload a video or add clips", category: "Media & library", section: "Media", keywords: "import file merge join", target: { tab: "media", group: "library" } },
  { name: "My videos", category: "Media & library", section: "Media", keywords: "recordings saved gallery", target: { action: "my-videos" } },
  { name: "Create images, video and sound effects with AI", category: "Media & library", section: "Media", keywords: "generate stock b-roll", target: { tab: "media", group: "ai" } },
  { name: "Templates", category: "Media & library", section: "Assets", keywords: "presets styles montage music photos slideshow intro capcut", target: { action: "templates" } },

  { name: "Transcribe video", category: "Captions", section: "Create", keywords: "subtitles speech to text whisper", target: { tab: "captions", group: "create", anchor: "tool-transcribe" } },
  { name: "Live captions", category: "Captions", section: "Create", keywords: "spoken language", target: { tab: "captions", group: "create", anchor: "tool-live-captions" } },
  { name: "Translate captions", category: "Captions", section: "Edit", keywords: "language both bilingual", target: { tab: "captions", group: "edit", anchor: "tool-translate" } },
  { name: "Edit captions", category: "Captions", section: "Edit", keywords: "srt txt transcript subtitles download", target: { tab: "captions", group: "edit", anchor: "tool-caption-list" } },
  { name: "Caption style", category: "Captions", section: "Style", keywords: "font color size highlight animation", target: { tab: "captions", group: "style" } },

  { name: "AI characters", category: "AI tools", section: "Assistants", keywords: "avatar replace person swap face presenter gallery zaviela kaivorn maristelle thalorin ishvari azhariel noemira renjiro sunhwa mateovar odalynde bramwick", target: { tab: "ai", group: "characters", anchor: "tool-characters" } },
  { name: "AI edit assistant", category: "AI tools", section: "Assistants", keywords: "agent plan", target: { tab: "ai", group: "edit" } },
  { name: "Transcript insights", category: "AI tools", section: "Assistants", keywords: "summary takeaways analysis", target: { tab: "ai", group: "insights" } },

  { name: "Aspect ratio", category: "Settings", section: "Project & video", keywords: "vertical widescreen square shorts reels size", target: { tab: "settings", anchor: "tool-project" } },
  { name: "Show or hide the picture", category: "Settings", section: "Project & video", keywords: "video disable audio only", target: { tab: "settings", anchor: "tool-project" } },
  { name: "Export", category: "Settings", section: "Output & export", keywords: "save download render share", target: { action: "export" } },
  { name: "Help center", category: "Settings", section: "App", target: { action: "help" } },

  ...VIDEO_EFFECTS.map((effect): Tool => ({
    name: effect.name, category: "Effects", section: effect.category, keywords: effect.description, searchOnly: true,
    target: { tab: "effects", group: effect.category === "AI & Background" ? "background" : "gallery", anchor: `effect-${effect.id}` },
  })),
  ...VIDEO_TRANSITIONS.map((item): Tool => ({
    name: item.name, category: "Effects", section: "Transitions", keywords: `transition ${item.description}`, searchOnly: true, target: { action: "transitions" },
  })),
  ...SCENES.map((item): Tool => ({
    name: item.name, category: "Overlays", section: "Intro & outro", keywords: "scene", searchOnly: true, target: { tab: "overlays", group: "scenes" },
  })),
];

export function searchTools(query: string): Tool[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return TOOLS.filter((tool) => !tool.searchOnly);
  return TOOLS.filter((tool) => {
    const text = `${tool.name} ${tool.category} ${tool.section} ${tool.keywords ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
