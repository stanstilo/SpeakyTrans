export type Caption = {
  id: number;
  text: string;
  translation?: string;
  translationLanguage?: string;
  start: number;
  end: number;
  /** How far `start` and `end` were moved to follow an AI voice. Subtract it to get the time in the recording. */
  voiceShift?: { start: number; end: number };
};

export type CaptionStyle = "classic" | "highlight" | "minimal";
export type CaptionFont = "dm-sans" | "manrope" | "noto-sans" | "arial" | "impact"
  | "anton" | "bebas-neue" | "oswald" | "montserrat" | "poppins" | "archivo-black" | "league-spartan"
  | "playfair-display" | "cinzel" | "cormorant-garamond" | "dm-serif-display" | "abril-fatface"
  | "great-vibes" | "dancing-script" | "pacifico" | "lobster" | "satisfy" | "caveat" | "permanent-marker"
  | "bangers" | "fredoka" | "righteous" | "orbitron" | "special-elite";
export type CaptionAccentPlacement = "start" | "middle" | "end" | "alternating" | "manual";
export type CaptionActiveHighlight = "fill" | "pill" | "underline" | "off";
export type CaptionEmphasisMode = "off" | "automatic" | "manual";
export type CaptionEmphasisStyle = "scale" | "bold" | "uppercase" | "glow";
export type CaptionRevealAnimation = "none" | "pop" | "fade" | "slide-up" | "scale-bounce" | "typewriter";
export type CaptionBackgroundMode = "preset" | "custom" | "none";
export type CaptionCustomization = {
  font: CaptionFont;
  fontSize: number;
  primaryColor: string;
  secondaryColor: string;
  accentPlacement: CaptionAccentPlacement;
  accentWordCount: number;
  manualWordSelections: Record<number, number[]>;
  strokeWidth: number;
  strokeColor: string;
  shadow: boolean;
  backgroundMode: CaptionBackgroundMode;
  backgroundColor: string;
  backgroundOpacity: number;
  activeHighlight: CaptionActiveHighlight;
  emphasisMode: CaptionEmphasisMode;
  emphasisStyle: CaptionEmphasisStyle;
  emphasisWords: string[];
  revealAnimation: CaptionRevealAnimation;
};
export type VideoFilter = "none" | "warm" | "mono" | "cool";
export type VideoAspectRatio = "auto" | "9:16" | "16:9" | "1:1" | "4:5";
export type VideoMotionKeyframe = {
  zoom: number;
  panX: number;
  panY: number;
  rotateX: number;
  rotateY: number;
  rotateZ: number;
};
export type VideoTransform = {
  aspectRatio: VideoAspectRatio;
  speed: number;
  cropZoom: number;
  cropX: number;
  cropY: number;
  stabilization: boolean;
  motionStart: VideoMotionKeyframe;
  motionEnd: VideoMotionKeyframe;
};
export type ColorWheelAdjustment = {
  red: number;
  green: number;
  blue: number;
};
export type VideoColorGrade = {
  brightness: number;
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
  tint: number;
  shadows: ColorWheelAdjustment;
  midtones: ColorWheelAdjustment;
  highlights: ColorWheelAdjustment;
  redCurve: number;
  greenCurve: number;
  blueCurve: number;
  hueCurve: number;
  saturationCurve: number;
  qualifierEnabled: boolean;
  qualifierHue: number;
  qualifierWidth: number;
  qualifierSaturation: number;
  lutCube: string;
  backgroundImage: File | null;
  /** How strong each video effect is, in percent. Effects left out use the strength they start with. */
  effectLevels?: EffectLevels;
};
export const DEFAULT_VIDEO_COLOR_GRADE: VideoColorGrade = {
  brightness: 100,
  exposure: 0,
  contrast: 100,
  saturation: 100,
  temperature: 0,
  tint: 0,
  shadows: { red: 0, green: 0, blue: 0 },
  midtones: { red: 0, green: 0, blue: 0 },
  highlights: { red: 0, green: 0, blue: 0 },
  redCurve: 0,
  greenCurve: 0,
  blueCurve: 0,
  hueCurve: 0,
  saturationCurve: 0,
  qualifierEnabled: false,
  qualifierHue: 180,
  qualifierWidth: 60,
  qualifierSaturation: 0,
  lutCube: "",
  backgroundImage: null,
};
export const DEFAULT_VIDEO_TRANSFORM: VideoTransform = {
  aspectRatio: "auto",
  speed: 1,
  cropZoom: 1,
  cropX: 0,
  cropY: 0,
  stabilization: false,
  motionStart: { zoom: 1, panX: 0, panY: 0, rotateX: 0, rotateY: 0, rotateZ: 0 },
  motionEnd: { zoom: 1, panX: 0, panY: 0, rotateX: 0, rotateY: 0, rotateZ: 0 },
};
export type VideoEffectId =
  | "brightness" | "contrast" | "exposure" | "saturation" | "black-white" | "sepia"
  | "vignette" | "glow" | "invert" | "vhs" | "film-grain" | "glitch" | "halftone"
  | "cartoon" | "thermal" | "night-vision" | "crt-scanlines" | "soft-blur"
  | "mirror" | "flip-vertical" | "zoom" | "camera-shake" | "remove-background"
  | "sharpen" | "motion-blur" | "chromatic-aberration" | "fisheye"
  | "ripple" | "wave-distortion" | "stop-motion";

export type EffectLevels = Partial<Record<VideoEffectId, number>>;

/** "voice": the lips follow the sound and the rest moves by itself. "person": copies the head, eyes and lips in the video. */
export type CharacterMovement = "voice" | "person";

export type CharacterSwap = {
  characterId: string;
  mode: "animated" | "realistic";
  /** What moves an animated character. Left out on older swaps, which copied the person. */
  movement?: CharacterMovement;
  blob: Blob;
  durationSeconds: number;
  /** Whether nothing else had replaced the recorded footage before the character did. */
  fromOriginal: boolean;
};

/** Set while the picture is re-timed so the mouth follows an AI voice. */
export type VoiceFit = {
  /** The footage with its own timing, and with the character if there is one. */
  blob: Blob;
  durationSeconds: number;
  points: { at: number; from: number }[];
  fromOriginal: boolean;
};
/** What has been done to the footage being edited. Anything left out is undone. */
export type FootageChanges = { character?: Omit<CharacterSwap, "fromOriginal">; voiceFit?: Omit<VoiceFit, "fromOriginal"> };

export type RecordedVideo = {
  id: string;
  blob: Blob;
  previewUrl: string;
  sourceBlob?: Blob;
  sourcePreviewUrl?: string;
  /** The footage as first recorded. Set once added clips have replaced `sourceBlob`, so the recording can be reverted. */
  originalSource?: { blob?: Blob; durationSeconds?: number };
  /** Set while an AI character stands in for the person. Keeps the footage from before, so they can be brought back. */
  characterSwap?: CharacterSwap;
  voiceFit?: VoiceFit;
  /** Captions, caption style and filter as recorded. Later changes are kept in `edits`. */
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  videoFilter?: VideoFilter;
  edits?: RecordedVideoEdits;
  /** Length measured while recording; used when the browser can't report the file's duration. */
  durationSeconds?: number;
  /** What was recorded; screen recordings keep their own shape instead of the 9:16 camera frame. */
  recordingSource?: "camera" | "screen" | "screen-camera";
  orientation?: "portrait" | "landscape";
  createdAt: number;
};

/** A clip on the timeline, in seconds. Gaps between clips are skipped in playback and export. */
export type VideoSegment = {
  id: string;
  start: number;
  end: number;
  /** Where the clip begins in the video file. Left out while that is the same as `start`. */
  offset?: number;
  /** The part of the file this clip's footage covers, so trimming can't reach into other added videos. */
  sourceMin?: number;
  sourceMax?: number;
  /** 0.5 plays this clip in half-speed slow motion, taking twice as long on the timeline. Left out for normal speed. */
  speed?: number;
  /** True once this clip's sound was moved to its own track, so the clip itself is silent. */
  audioDetached?: boolean;
};

export type VideoTransitionId =
  | "hard-cut" | "cross-dissolve" | "fade-black" | "fade-white" | "match-cut" | "j-l-cut"
  | "whip-pan" | "zoom-blur" | "push" | "slide" | "camera-fly-through"
  | "shape-wipe" | "mask-reveal" | "morph" | "glitch" | "flash" | "light-leak"
  | "rgb-split" | "particle-dissolve" | "logo-stinger"
  | "glass-panels" | "sparkle-wipe" | "gold-ornaments" | "film-burn" | "light-sweep" | "brush-stroke"
  | "ink-spread" | "slat-reveal" | "diagonal-split" | "cube-3d" | "spin-zoom" | "color-curtains";

export type VideoTransition = {
  id: string;
  fromSegmentId: string;
  toSegmentId: string;
  type: VideoTransitionId;
  duration: number;
  audioMode?: "j-cut" | "l-cut";
};

export type VisualTextStyle = "standard" | "title" | "lower-third";
export type VisualTextAnimation = "none" | "fade" | "slide-up" | "pop" | "typewriter";

/** Animated intro, outro and in-between title scenes. */
export type SceneId = "glass-panels" | "gold-celebration" | "light-rays" | "film-burn" | "bold-bars" | "cinema";
export type ScenePlacement = "intro" | "outro" | "between";

export type VisualOverlay = {
  id: string;
  /** For a scene, `text` is its title and may be empty. */
  kind: "text" | "image" | "video" | "scene";
  scene?: SceneId;
  placement?: ScenePlacement;
  start: number;
  end: number;
  text?: string;
  asset?: Blob;
  name?: string;
  color?: string;
  fontSize?: number;
  font?: CaptionFont;
  style?: VisualTextStyle;
  animation?: VisualTextAnimation;
  alignment?: "left" | "center" | "right";
  positionX?: number;
  positionY?: number;
  /** Images and videos: width as a percentage of the frame's width, and shape as width / height. */
  size?: number;
  aspect?: number;
  /** Videos: where in the file it starts playing, how long the file is, and its sound. */
  sourceOffset?: number;
  sourceDuration?: number;
  volume?: number;
  muted?: boolean;
};

/** A piece of the voiceover audio placed on the timeline. `offset` is where the clip begins inside the audio file. */
export type VoiceoverClip = {
  id: string;
  start: number;
  offset: number;
  duration: number;
};

export type VoiceoverTrack = {
  id: string;
  blob: Blob;
  previewUrl: string;
  name: string;
  sourceDuration: number;
  volume: number;
  muted?: boolean;
  clips: VoiceoverClip[];
};

export type VoiceoverSelection = {
  provider: "azure" | "elevenlabs";
  voiceId: string;
  voiceName: string;
  language: string;
  pace: number;
  preserveBackground: boolean;
};

export type PersistedVoiceoverTrack = Omit<VoiceoverTrack, "previewUrl">;
/** `source` is the video's own sound after it was extracted from the clip. */
export type AudioTrackKind = "music" | "effects" | "source";
export type PersistedAudioTrack = PersistedVoiceoverTrack & {
  kind: AudioTrackKind;
};
export type AudioTimelineTrack = VoiceoverTrack & {
  kind: AudioTrackKind;
};

/** Timeline tracks that are switched off. They keep their content but are left out of the preview and export. */
export type HiddenTracks = { captions?: boolean; overlays?: boolean; transitions?: boolean };

export type RecordedVideoEdits = {
  /** When these edits last changed. */
  savedAt?: number;
  /** The video file's real length while editing, which tells an untouched clip from a trimmed one. */
  sourceDuration?: number;
  captions: Caption[];
  segments: VideoSegment[];
  transitions?: VideoTransition[];
  overlays?: VisualOverlay[];
  voiceover: PersistedVoiceoverTrack | null;
  audioTracks?: PersistedAudioTrack[];
  audioDucking?: boolean;
  masterVolume?: number;
  cleanedAudioBlob?: Blob | null;
  captionStyle: CaptionStyle;
  captionCustomization?: CaptionCustomization;
  videoFilter: VideoFilter;
  videoTransform?: VideoTransform;
  colorGrade?: VideoColorGrade;
  videoEffects?: VideoEffectId[];
  originalVolume: number;
  videoDisabled?: boolean;
  clipAudioMuted?: boolean;
  clipAudioDisabled?: boolean;
  hiddenTracks?: HiddenTracks;
  sourceLanguage: string;
  translationEnabled: boolean;
  targetLanguage: string;
  /** Shows the spoken text with its translation underneath, instead of the translation alone. */
  bilingualCaptions?: boolean;
};

export type SpeechRecognitionAlternative = {
  transcript: string;
};

export type SpeechRecognitionResult = {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternative;
};

export type SpeechRecognitionEvent = Event & {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResult;
  };
};

export interface SpeechRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

export type SpeechRecognitionConstructor = new () => SpeechRecognition;
