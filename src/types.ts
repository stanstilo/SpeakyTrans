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

export type RecordedVideo = {
  id: string;
  blob: Blob;
  previewUrl: string;
  sourceBlob?: Blob;
  sourcePreviewUrl?: string;
  captions?: Caption[];
  captionStyle?: CaptionStyle;
  videoFilter?: VideoFilter;
  createdAt: number;
};

export type VoiceoverTrack = {
  id: string;
  blob: Blob;
  previewUrl: string;
  name: string;
  start: number;
  duration: number;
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
