export type Caption = {
  id: number;
  text: string;
  translation?: string;
  translationLanguage?: string;
  start: number;
  end: number;
};

export type CaptionStyle = "classic" | "highlight" | "minimal";
export type VideoFilter = "none" | "warm" | "mono" | "cool";
export type VideoEffectId =
  | "brightness" | "contrast" | "exposure" | "saturation" | "black-white" | "sepia"
  | "vignette" | "glow" | "invert" | "vhs" | "film-grain" | "glitch" | "halftone"
  | "cartoon" | "thermal" | "night-vision" | "crt-scanlines" | "soft-blur"
  | "mirror" | "flip-vertical" | "zoom" | "camera-shake";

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

export type PersistedVoiceoverTrack = Omit<VoiceoverTrack, "previewUrl">;

export type RecordedVideoEdits = {
  captions: Caption[];
  segments: VideoSegment[];
  voiceover: PersistedVoiceoverTrack | null;
  cleanedAudioBlob?: Blob | null;
  captionStyle: CaptionStyle;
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
