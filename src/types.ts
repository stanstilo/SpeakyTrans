export type Caption = {
  id: number;
  text: string;
  translation?: string;
  translationLanguage?: string;
  start: number;
  end: number;
};

export type CaptionStyle = "classic" | "highlight" | "minimal";
export type CaptionFont = "dm-sans" | "manrope" | "noto-sans" | "arial" | "impact";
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
export type VideoEffectId =
  | "brightness" | "contrast" | "exposure" | "saturation" | "black-white" | "sepia"
  | "vignette" | "glow" | "invert" | "vhs" | "film-grain" | "glitch" | "halftone"
  | "cartoon" | "thermal" | "night-vision" | "crt-scanlines" | "soft-blur"
  | "mirror" | "flip-vertical" | "zoom" | "camera-shake" | "remove-background";

export type RecordedVideo = {
  id: string;
  blob: Blob;
  previewUrl: string;
  sourceBlob?: Blob;
  sourcePreviewUrl?: string;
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

/** A kept range of the source video, in source-time seconds. Gaps between segments are cut out of the export. */
export type VideoSegment = {
  id: string;
  start: number;
  end: number;
};

export type VideoTransitionId =
  | "hard-cut" | "cross-dissolve" | "fade-black" | "fade-white" | "match-cut" | "j-l-cut"
  | "whip-pan" | "zoom-blur" | "push" | "slide" | "camera-fly-through"
  | "shape-wipe" | "mask-reveal" | "morph" | "glitch" | "flash" | "light-leak"
  | "rgb-split" | "particle-dissolve" | "logo-stinger";

export type VideoTransition = {
  id: string;
  fromSegmentId: string;
  toSegmentId: string;
  type: VideoTransitionId;
  duration: number;
  audioMode?: "j-cut" | "l-cut";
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

export type RecordedVideoEdits = {
  captions: Caption[];
  segments: VideoSegment[];
  transitions?: VideoTransition[];
  voiceover: PersistedVoiceoverTrack | null;
  cleanedAudioBlob?: Blob | null;
  captionStyle: CaptionStyle;
  captionCustomization?: CaptionCustomization;
  videoFilter: VideoFilter;
  videoEffects?: VideoEffectId[];
  originalVolume: number;
  videoDisabled?: boolean;
  clipAudioMuted?: boolean;
  clipAudioDisabled?: boolean;
  sourceLanguage: string;
  translationEnabled: boolean;
  targetLanguage: string;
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
