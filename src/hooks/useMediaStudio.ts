import { editSignature } from "../lib/savedEdits";
import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Caption,
  CaptionCustomization,
  CaptionStyle,
  FootageChanges,
  RecordedVideo,
  RecordedVideoEdits,
  SpeechRecognition,
  SpeechRecognitionConstructor,
  SpeechRecognitionEvent,
  VideoFilter,
} from "../types";
import {
  cleanTranscript,
  createDefaultCaptionCustomization,
  drawStyledCaption,
  drawStyledCaptionStack,
  getCaptionWordTiming,
} from "../lib/captionText";
import { preloadTranscriber, transcribeRecording } from "../lib/transcribe";
import { getSupportedRecordingFormats, type VideoFormat } from "../lib/videoFormats";
import { findCaptionAt, MIN_CAPTION_DURATION } from "../lib/timeline";
import { createVoiceActivityTracker, findSpeechEnd, findSpeechStart, type VoiceActivityTracker } from "../lib/voiceActivity";
import {
  CaptureError, createFrameTicker, isScreenCaptureSupported, openCaptureSession, outputSize,
  type CameraBubblePosition, type CameraCorner, type CameraZoom, type CaptureSession, type RecordingSource, type VideoOrientation,
} from "../lib/screenCapture";
import {
  deleteSavedRecording, loadSavedRecordings, revokeRecordingUrls, saveRecording,
  saveRecordingEdits as saveRecordingEditsToStorage, saveRevertedRecording,
} from "../lib/recordingStorage";

type CaptureState = "idle" | "starting" | "recording" | "paused" | "stopping";
type DeleteRecordingResult = { ok: true } | { ok: false; message: string };

function describeStorageError(error: unknown) {
  return error instanceof Error ? error.message : "The browser did not provide more details.";
}

function getRecognitionConstructor(): SpeechRecognitionConstructor | undefined {
  const browser = window as Window & {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

function elapsedSince(startedAt: number): number {
  return startedAt ? Math.max(0, (performance.now() - startedAt) / 1000) : 0;
}

/** Fallback when no mic level data is available: recognizers report words roughly this long after they're spoken. */
const RECOGNITION_ONSET_LATENCY = 0.8;
const RECOGNITION_END_LATENCY = 0.5;
/** How long a finished caption line stays visible after speech ends (unless the next line starts sooner). */
const CAPTION_HOLD_SECONDS = 0.7;
const MAX_VISIBLE_CAPTION_WORDS = 8;

function estimateSpeechDuration(text: string): number {
  return Math.max(0.5, text.trim().split(/\s+/).length * 0.32);
}

function appendCaptionText(current: string, addition: string): string {
  const cleanAddition = addition.trim();
  return cleanAddition ? [current, cleanAddition].filter(Boolean).join(" ") : current;
}

function waitForRecognitionEnd(promise: Promise<void>, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => resolve(false), timeoutMs);
    void promise.then(() => {
      window.clearTimeout(timeout);
      resolve(true);
    });
  });
}

function waitForVideoDimensions(video: HTMLVideoElement, timeoutMs: number): Promise<void> {
  if (video.videoWidth > 0 && video.videoHeight > 0) return Promise.resolve();
  return new Promise((resolve) => {
    let timeout = 0;
    const finish = () => {
      window.clearTimeout(timeout);
      video.removeEventListener("loadedmetadata", finish);
      video.removeEventListener("resize", finish);
      resolve();
    };
    video.addEventListener("loadedmetadata", finish);
    video.addEventListener("resize", finish);
    timeout = window.setTimeout(finish, timeoutMs);
  });
}

export function useMediaStudio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const compositorVideoRef = useRef<HTMLVideoElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sourceRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const recognitionDrainRef = useRef<Promise<void> | null>(null);
  const animationRef = useRef<number | null>(null);
  const elapsedTimer = useRef<number | null>(null);
  const recordingStartedAt = useRef(0);
  const recordedElapsed = useRef(0);
  const recordingActive = useRef(false);
  const recordedDuration = useRef(0);
  const captureSessionRef = useRef<CaptureSession | null>(null);
  const drawTickerStop = useRef<(() => void) | null>(null);
  const stopRecordingRef = useRef<() => void>(() => undefined);
  const recognitionEnabled = useRef(false);
  const recognitionRestartTimer = useRef<number | null>(null);
  const recognitionRetryAttempt = useRef(0);
  const pendingRecognitionText = useRef("");
  const pendingRecognitionStart = useRef<number | null>(null);
  const pendingRecognitionEnd = useRef<number | null>(null);
  const voiceActivityRef = useRef<VoiceActivityTracker | null>(null);
  /** Recording time up to which detected speech already belongs to a committed caption. */
  const speechCursor = useRef(0);
  const recognitionErrorShown = useRef(false);
  const recordingsRef = useRef<RecordedVideo[]>([]);
  /** The list last opened in the editor, used to tell which recording is on screen. */
  const loadedCaptionsRef = useRef<Caption[] | null>(null);
  const [pendingTranscriptions, setPendingTranscriptions] = useState(0);
  const recognitionSupported = Boolean(getRecognitionConstructor());
  const availableRecordingFormats = getSupportedRecordingFormats();
  const preferredFormat = availableRecordingFormats.find((format) => format.id === "mp4")?.id
    ?? availableRecordingFormats[0]?.id
    ?? "webm";

  const [captureState, setCaptureState] = useState<CaptureState>("idle");
  const [liveCaptionsEnabled, setLiveCaptionsEnabledState] = useState(recognitionSupported);
  const liveCaptionsEnabledRef = useRef(recognitionSupported);
  const [caption, setCaption] = useState("");
  const [interimCaption, setInterimCaption] = useState<Caption | null>(null);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [sourceLanguage, setSourceLanguage] = useState("en-US");
  const sourceLanguageRef = useRef(sourceLanguage);
  sourceLanguageRef.current = sourceLanguage;
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("minimal");
  const [captionCustomization, setCaptionCustomization] = useState<CaptionCustomization>(createDefaultCaptionCustomization);
  const [videoFilter, setVideoFilter] = useState<VideoFilter>("none");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [mediaError, setMediaError] = useState("");
  const [recordings, setRecordings] = useState<RecordedVideo[]>([]);
  const [isRecordingsLoading, setIsRecordingsLoading] = useState(true);
  const [recordingsLoadError, setRecordingsLoadError] = useState("");
  const [recordingsSaveError, setRecordingsSaveError] = useState("");
  const recordingsLoadGeneration = useRef(0);
  const [recordingFormat, setRecordingFormat] = useState<VideoFormat>(preferredFormat);
  const [recordingSource, setRecordingSource] = useState<RecordingSource>("camera");
  const [cameraZoom, setCameraZoom] = useState<CameraZoom>(1);
  const [cameraCorner, setCameraCornerState] = useState<CameraCorner>("bottom-right");
  const cameraCornerRef = useRef<CameraCorner>("bottom-right");
  const [cameraPosition, setCameraPositionState] = useState<CameraBubblePosition | null>(null);
  const cameraPositionRef = useRef<CameraBubblePosition | null>(null);
  const [cameraPreviewStream, setCameraPreviewStream] = useState<MediaStream | null>(null);
  const [captureOrientation, setCaptureOrientation] = useState<VideoOrientation>("portrait");
  const screenCaptureSupported = isScreenCaptureSupported();
  const currentRecordingTime = useCallback(
    () => recordedElapsed.current + (recordingActive.current ? elapsedSince(recordingStartedAt.current) : 0),
    [],
  );
  const setCameraCorner = useCallback((corner: CameraCorner) => {
    cameraCornerRef.current = corner;
    cameraPositionRef.current = null;
    setCameraPositionState(null);
    setCameraCornerState(corner);
  }, []);
  const setCameraPosition = useCallback((position: CameraBubblePosition) => {
    const normalized = {
      x: Math.min(1, Math.max(0, Number.isFinite(position.x) ? position.x : 0)),
      y: Math.min(1, Math.max(0, Number.isFinite(position.y) ? position.y : 0)),
    };
    cameraPositionRef.current = normalized;
    setCameraPositionState(normalized);
    const corner: CameraCorner = normalized.y < 0.5
      ? normalized.x < 0.5 ? "top-left" : "top-right"
      : normalized.x < 0.5 ? "bottom-left" : "bottom-right";
    cameraCornerRef.current = corner;
    setCameraCornerState(corner);
  }, []);

  const loadPersistedRecordings = useCallback(async () => {
    const generation = ++recordingsLoadGeneration.current;
    setIsRecordingsLoading(true);
    setRecordingsLoadError("");
    let restored: RecordedVideo[] = [];

    try {
      restored = await loadSavedRecordings();
      if (generation !== recordingsLoadGeneration.current) {
        restored.forEach(revokeRecordingUrls);
        return;
      }

      const currentIds = new Set(recordingsRef.current.map((recording) => recording.id));
      const newRecordings = restored.filter((recording) => {
        if (currentIds.has(recording.id)) {
          revokeRecordingUrls(recording);
          return false;
        }
        return true;
      });
      const combined = [...newRecordings, ...recordingsRef.current]
        .sort((first, second) => second.createdAt - first.createdAt);
      recordingsRef.current = combined;
      setRecordings(combined);
      setMediaError((current) => current.startsWith("Could not restore saved videos:") ? "" : current);
    } catch (error) {
      if (generation === recordingsLoadGeneration.current) {
        const message = `Could not restore saved videos: ${describeStorageError(error)}`;
        setRecordingsLoadError(message);
        setMediaError(message);
      }
    } finally {
      if (generation === recordingsLoadGeneration.current) setIsRecordingsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPersistedRecordings();
    return () => {
      recordingsLoadGeneration.current += 1;
    };
  }, [loadPersistedRecordings]);

  // Fetch and cache the transcription model as soon as the studio opens.
  useEffect(() => preloadTranscriber(), []);

  const captionsRef = useRef(captions);
  const interimCaptionRef = useRef(interimCaption);
  const captionTranslationOverlayRef = useRef({ enabled: false, text: "", bilingual: false });
  const captionStyleRef = useRef(captionStyle);
  const captionCustomizationRef = useRef(captionCustomization);
  const videoFilterRef = useRef(videoFilter);
  captionsRef.current = captions;
  interimCaptionRef.current = interimCaption;
  captionStyleRef.current = captionStyle;
  captionCustomizationRef.current = captionCustomization;
  videoFilterRef.current = videoFilter;

  const addCaption = useCallback((text: string, start: number, end: number): number | null => {
    const cleanText = text.trim();
    if (!cleanText || !Number.isFinite(start) || !Number.isFinite(end)) return null;
    const id = Date.now() + Math.random();
    const safeStart = Math.max(0, start);
    setCaptions((current) => [
      ...current,
      { id, text: cleanText, start: safeStart, end: Math.max(safeStart + MIN_CAPTION_DURATION, end) },
    ]);
    return id;
  }, []);

  /**
   * Adds a finished live caption. Each line is held on screen for a moment after speech ends so it can be
   * read (and doesn't vanish the instant the recognizer finalizes it); the hold is cut short when the
   * next line begins, so lines never overlap.
   */
  const addRecognizedCaption = useCallback((text: string, start: number, end: number) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    const current = captionsRef.current;
    const ordered = [...current].sort((first, second) => first.start - second.start);
    const previous = ordered[ordered.length - 1];
    let safeStart = Math.max(0, start);
    const updated = [...current];
    if (previous && previous.end > safeStart) {
      if (safeStart - previous.start >= MIN_CAPTION_DURATION) {
        // Trim the previous line's on-screen hold so the new line starts on time.
        const index = updated.findIndex((item) => item.id === previous.id);
        updated[index] = { ...previous, end: safeStart };
      } else {
        safeStart = previous.end;
      }
    }
    const spokenEnd = Math.max(end, safeStart + Math.min(estimateSpeechDuration(cleanText), 1));
    updated.push({ id: Date.now() + Math.random(), text: cleanText, start: safeStart, end: spokenEnd + CAPTION_HOLD_SECONDS });
    captionsRef.current = updated;
    setCaptions(updated);
  }, []);

  /** When the words first reported at `observedAt` were actually spoken (from mic levels, else a latency estimate). */
  const speechStartFor = useCallback((observedAt: number): number => {
    const segments = voiceActivityRef.current?.segments;
    const detected = segments ? findSpeechStart(segments, speechCursor.current, observedAt) : null;
    return detected ?? Math.max(speechCursor.current, observedAt - RECOGNITION_ONSET_LATENCY);
  }, []);

  /** When speech for a line that began at `start` actually stopped, as of `observedAt`. */
  const speechEndFor = useCallback((start: number, observedAt: number): number => {
    const segments = voiceActivityRef.current?.segments;
    const detected = segments ? findSpeechEnd(segments, start, observedAt) : null;
    return Math.max(start + MIN_CAPTION_DURATION, detected ?? observedAt - RECOGNITION_END_LATENCY);
  }, []);

  const commitRecognizedCaption = useCallback((text: string, start: number | null, observedAt: number) => {
    const safeStart = start ?? speechStartFor(Math.max(0, observedAt - estimateSpeechDuration(text) + RECOGNITION_ONSET_LATENCY));
    const end = speechEndFor(safeStart, observedAt);
    speechCursor.current = Math.max(speechCursor.current, end);
    addRecognizedCaption(text, safeStart, end);
  }, [addRecognizedCaption, speechEndFor, speechStartFor]);

  const stopDrawLoop = useCallback(() => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
    drawTickerStop.current?.();
    drawTickerStop.current = null;
    voiceActivityRef.current?.stop();
  }, []);

  const releaseCaptureSession = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    compositorVideoRef.current?.pause();
    if (compositorVideoRef.current) compositorVideoRef.current.srcObject = null;
    compositorVideoRef.current = null;
    setCameraPreviewStream(null);
    captureSessionRef.current?.stop();
    captureSessionRef.current = null;
  }, []);

  const startRecognition = useCallback(() => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      recognitionEnabled.current = false;
      setMediaError("Live captions are not supported in this browser. Try a recent version of Chrome or Edge.");
      return;
    }
    if (recognitionRef.current) {
      recognitionEnabled.current = true;
      return;
    }

    recognitionEnabled.current = true;
    recognitionRetryAttempt.current = 0;
    recognitionErrorShown.current = false;

    // Recent words kept on screen when the browser ends one session and a new one starts.
    let carriedText = "";

    const scheduleRestart = (startSession: () => void, useBackoff = true) => {
      if (!recordingActive.current || !recognitionEnabled.current || recognitionRestartTimer.current !== null) return;
      const delay = useBackoff ? Math.min(250 * (2 ** recognitionRetryAttempt.current), 1000) : 0;
      if (useBackoff) recognitionRetryAttempt.current += 1;
      recognitionRestartTimer.current = window.setTimeout(() => {
        recognitionRestartTimer.current = null;
        if (!recordingActive.current || !recognitionEnabled.current) return;
        if (recognitionRef.current) {
          scheduleRestart(startSession);
          return;
        }
        startSession();
      }, delay);
    };

    const startSession = () => {
      if (!recordingActive.current || !recognitionEnabled.current) return;
      const recognition = new Recognition();
      const finalizedResults = new Set<number>();
      const resultStartedAt = new Map<number, number>();
      let sessionFinalizedText = carriedText;
      const sessionStartedAt = performance.now();
      recognition.lang = sourceLanguageRef.current;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event: SpeechRecognitionEvent) => {
        if (!recognitionEnabled.current) return;
        const interim: string[] = [];
        let interimStart: number | null = null;
        let interimEnd: number | null = null;
        let receivedFinal = false;
        const observedAt = currentRecordingTime();
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const text = cleanTranscript(result[0]?.transcript ?? "", recognition.lang);
          if (!text) continue;
          if (result.isFinal) {
            if (!finalizedResults.has(index)) {
              finalizedResults.add(index);
              sessionFinalizedText = appendCaptionText(sessionFinalizedText, text);
              commitRecognizedCaption(text, resultStartedAt.get(index) ?? null, observedAt);
              resultStartedAt.delete(index);
              receivedFinal = true;
            }
          } else {
            const start = resultStartedAt.get(index) ?? speechStartFor(observedAt);
            resultStartedAt.set(index, start);
            interimStart = interimStart === null ? start : Math.min(interimStart, start);
            const end = speechEndFor(start, observedAt);
            interimEnd = interimEnd === null ? end : Math.max(interimEnd, end);
            interim.push(text);
          }
        }
        pendingRecognitionText.current = interim.join(" ").trim();
        pendingRecognitionStart.current = interimStart;
        pendingRecognitionEnd.current = interimEnd;
        const interimText = pendingRecognitionText.current;
        setCaption(appendCaptionText(sessionFinalizedText, interimText));
        setInterimCaption(interimText && interimStart !== null
          ? {
              id: -1,
              text: interimText,
              start: interimStart,
              end: Math.max(interimStart + MIN_CAPTION_DURATION, interimEnd ?? observedAt),
            }
          : null);
        if (receivedFinal || pendingRecognitionText.current) recognitionRetryAttempt.current = 0;
        if (receivedFinal || pendingRecognitionText.current) {
          if (recognitionRestartTimer.current !== null) {
            window.clearTimeout(recognitionRestartTimer.current);
            recognitionRestartTimer.current = null;
          }
        }
        if (recognitionErrorShown.current && (receivedFinal || pendingRecognitionText.current)) {
          recognitionErrorShown.current = false;
          setMediaError("");
        }
      };
      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition || !recognitionEnabled.current) return;
        const error = event.error;
        if (!error) return;
        if (error === "no-speech" || error === "aborted") return; // onend restarts
        const fatalMessages: Record<string, string> = {
          "not-allowed": "Live captions are blocked. Allow speech recognition or microphone access in your browser settings.",
          "service-not-allowed": "This browser does not allow its speech recognition service. Try another supported browser.",
          "audio-capture": "Live captions cannot access the microphone. Check your browser microphone settings.",
          "language-not-supported": "Live captions do not support the selected spoken language in this browser.",
        };
        const message = fatalMessages[error];
        setMediaError(message ?? (error === "network"
          ? "The speech recognition connection was interrupted. Live captions will retry automatically."
          : `Speech recognition: ${error}. Live captions will retry automatically.`));
        recognitionErrorShown.current = true;
        if (message) {
          recognitionEnabled.current = false;
          liveCaptionsEnabledRef.current = false;
          setLiveCaptionsEnabledState(false);
          if (recognitionRestartTimer.current !== null) {
            window.clearTimeout(recognitionRestartTimer.current);
            recognitionRestartTimer.current = null;
          }
        } else {
          scheduleRestart(startSession);
        }
      };
      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        recognitionRef.current = null;
        const unfinishedText = pendingRecognitionText.current.trim();
        if (unfinishedText) {
          commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, currentRecordingTime());
          sessionFinalizedText = appendCaptionText(sessionFinalizedText, unfinishedText);
          pendingRecognitionText.current = "";
          pendingRecognitionStart.current = null;
          pendingRecognitionEnd.current = null;
        }
        carriedText = sessionFinalizedText.split(/\s+/).slice(-12).join(" ");
        setCaption(sessionFinalizedText);
        setInterimCaption(null);
        if (recordingActive.current && recognitionEnabled.current && liveCaptionsEnabledRef.current) {
          // Restart at once, but back off if sessions are ending almost immediately.
          scheduleRestart(startSession, performance.now() - sessionStartedAt < 1000);
        } else {
          recognitionEnabled.current = false;
        }
      };
      recognitionRef.current = recognition;
      try {
        recognition.start();
      } catch (error) {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        const message = error instanceof Error ? error.message : "Could not start speech recognition.";
        setMediaError(`Could not start live captions: ${message} Retrying automatically.`);
        recognitionErrorShown.current = true;
        scheduleRestart(startSession);
      }
    };

    startSession();
  }, [commitRecognizedCaption, currentRecordingTime, speechEndFor, speechStartFor]);

  const setLiveCaptionsEnabled = useCallback((enabled: boolean) => {
    if (enabled && !recognitionSupported) {
      setMediaError("Live captions are not supported in this browser. Try a recent version of Chrome or Edge.");
      return;
    }
    liveCaptionsEnabledRef.current = enabled;
    setLiveCaptionsEnabledState(enabled);
    if (!recordingActive.current) return;

    if (enabled) {
      startRecognition();
      return;
    }

    recognitionEnabled.current = false;
    if (recognitionRestartTimer.current !== null) {
      window.clearTimeout(recognitionRestartTimer.current);
      recognitionRestartTimer.current = null;
    }
    const unfinishedText = pendingRecognitionText.current.trim();
    if (unfinishedText) {
      commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, currentRecordingTime());
    }
    pendingRecognitionText.current = "";
    pendingRecognitionStart.current = null;
    pendingRecognitionEnd.current = null;
    setCaption("");
    setInterimCaption(null);
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.stop();
  }, [commitRecognizedCaption, currentRecordingTime, recognitionSupported, startRecognition]);

  /** Builds the captioned output canvas: 720×1280 cover for camera, the source's own shape for screen recordings. */
  const drawCaptionFrame = useCallback((keepSourceShape: boolean, sourceVideo: HTMLVideoElement | null = videoRef.current) => {
    const video = sourceVideo;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not create a video export canvas.");

    const { width, height } = outputSize(video?.videoWidth ?? 0, video?.videoHeight ?? 0, keepSourceShape);
    canvas.width = width;
    canvas.height = height;
    const landscape = width > height;
    const renderFrame = () => {
      context.fillStyle = "#19191c";
      context.fillRect(0, 0, width, height);
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const scale = keepSourceShape
          ? Math.min(width / video.videoWidth, height / video.videoHeight)
          : Math.max(width / video.videoWidth, height / video.videoHeight);
        const drawnWidth = video.videoWidth * scale;
        const drawnHeight = video.videoHeight * scale;
        const filter = videoFilterRef.current;
        context.filter = filter === "warm"
          ? "sepia(.18) saturate(1.12) hue-rotate(-6deg)"
          : filter === "mono"
            ? "grayscale(1)"
            : filter === "cool"
              ? "saturate(.9) hue-rotate(11deg) brightness(1.03)"
              : "none";
        context.drawImage(video, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
        context.filter = "none";
      }

      const currentTime = currentRecordingTime();
      const activeCaption = findCaptionAt(captionsRef.current, currentTime);
      const currentCaption = interimCaptionRef.current ?? activeCaption;
      const translationOverlay = captionTranslationOverlayRef.current;
      const spoken = currentCaption?.text ?? "";
      const texts = (translationOverlay.enabled
        ? translationOverlay.bilingual ? [spoken, translationOverlay.text] : [translationOverlay.text]
        : [spoken]).filter((text) => text.trim());
      if (!texts.length) return;
      const shortSide = Math.min(width, height);
      const customization = captionCustomizationRef.current;
      const fontSize = Math.max(20, Math.round(shortSide * 0.044 * customization.fontSize / 100));
      const blocks = texts.map((text) => {
        const words = text.trim().split(/\s+/).filter(Boolean);
        const timing = currentCaption
          ? getCaptionWordTiming(text, currentTime, currentCaption.start, currentCaption.end)
          : { index: words.length - 1, progress: 1 };
        const firstVisibleWord = Math.max(
          0,
          Math.min(words.length - MAX_VISIBLE_CAPTION_WORDS, timing.index - MAX_VISIBLE_CAPTION_WORDS + 1),
        );
        return {
          text: words.slice(firstVisibleWord, firstVisibleWord + MAX_VISIBLE_CAPTION_WORDS).join(" "),
          options: {
            captionId: currentCaption?.id,
            activeWordIndex: timing.index - firstVisibleWord,
            activeWordProgress: timing.progress,
            captionStyle: captionStyleRef.current,
          },
        };
      });
      const x = width / 2;
      const y = height * (landscape ? 0.78 : 0.72);
      if (blocks.length === 1) drawStyledCaption(context, blocks[0].text, x, y, width * 0.82, fontSize, customization, blocks[0].options);
      else drawStyledCaptionStack(context, blocks, x, y, width * 0.82, fontSize, customization);
    };

    return { canvas, renderFrame };
  }, [currentRecordingTime]);

  /** Replaces a saved recording's live captions with the full transcription, unless they've been edited. */
  const upgradeTranscript = useCallback(async (original: RecordedVideo, audio: Blob, language: string) => {
    setPendingTranscriptions((count) => count + 1);
    try {
      const transcribed = await transcribeRecording(audio, language);
      const recording = recordingsRef.current.find((item) => item.id === original.id);
      if (!transcribed.length || !recording) return; // nothing heard, or the video was deleted

      const originalCaptions = original.captions ?? [];
      const unedited = (items: Caption[] | undefined) => {
        const currentCaptions = items ?? [];
        return currentCaptions.length === originalCaptions.length && currentCaptions.every((item, index) => {
          const live = originalCaptions[index];
          return item.text === live.text && item.start === live.start && item.end === live.end;
        });
      };
      const source = loadedCaptionsRef.current;
      const openInEditor = recorderRef.current?.state === "inactive" && source !== null
        && (source === original.captions || source === recording.captions || source === recording.edits?.captions);
      const current = openInEditor ? captionsRef.current : recording.edits?.captions ?? recording.captions ?? [];
      if (!unedited(current)) return; // keep the user's own changes

      const updated: RecordedVideo = {
        ...recording,
        captions: transcribed,
        ...(recording.edits ? { edits: { ...recording.edits, captions: transcribed } } : {}),
      };
      recordingsRef.current = recordingsRef.current.map((item) => (item.id === updated.id ? updated : item));
      setRecordings(recordingsRef.current);
      if (openInEditor) {
        loadedCaptionsRef.current = transcribed;
        captionsRef.current = transcribed;
        setCaptions(transcribed);
      }
      await saveRecording(updated);
      if (updated.edits) await saveRecordingEditsToStorage(updated.id, updated.edits);
    } catch (error) {
      setMediaError(`Full transcription failed, so the live captions were kept: ${describeStorageError(error)}`);
    } finally {
      setPendingTranscriptions((count) => count - 1);
    }
  }, []);

  const startRecording = useCallback(async (onRecordingSaved?: (recording: RecordedVideo) => void) => {
    const format = getSupportedRecordingFormats().find((item) => item.id === recordingFormat);
    if (!format) {
      setMediaError("This browser cannot record the selected video format. Choose another format or update your browser.");
      return;
    }

    setCaptureState("starting");
    setMediaError("");
    setCameraPreviewStream(null);

    let composedStream: MediaStream | null = null;
    let sourceStream: MediaStream | null = null;
    const source = recordingSource;
    try {
      const session = await openCaptureSession(
        source,
        () => cameraCornerRef.current,
        () => cameraPositionRef.current,
        cameraZoom,
      );
      captureSessionRef.current = session;
      const stream = session.stream;
      const previewStream = session.previewStream;
      sourceStream = previewStream;
      streamRef.current = stream;
      setCameraPreviewStream(session.cameraStream);
      setCaptureOrientation(session.orientation);
      if (session.warning) setMediaError(session.warning);
      // Ending the share from the browser's own "Stop sharing" bar finishes the recording.
      session.screenTrack?.addEventListener("ended", () => stopRecordingRef.current(), { once: true });
      const sourceChunks: BlobPart[] = [];
      let resolveSourceRecording: (blob: Blob) => void = () => undefined;
      const sourceRecording = new Promise<Blob>((resolve) => {
        resolveSourceRecording = resolve;
      });
      const sourceRecorder = new MediaRecorder(stream, { mimeType: format.mimeType });
      sourceRecorderRef.current = sourceRecorder;
      sourceRecorder.ondataavailable = (event) => {
        if (event.data.size) sourceChunks.push(event.data);
      };
      sourceRecorder.onerror = () => setMediaError("The browser could not preserve the clean source video for editing.");
      sourceRecorder.onstop = () => {
        resolveSourceRecording(new Blob(sourceChunks, { type: sourceRecorder.mimeType || format.mimeType }));
        sourceRecorderRef.current = null;
      };
      if (videoRef.current) {
        videoRef.current.srcObject = previewStream;
        await videoRef.current.play();
      }

      let renderVideo = videoRef.current;
      if (source === "screen-camera") {
        const compositeVideo = document.createElement("video");
        compositeVideo.muted = true;
        compositeVideo.playsInline = true;
        compositeVideo.srcObject = stream;
        compositorVideoRef.current = compositeVideo;
        await compositeVideo.play();
        await waitForVideoDimensions(compositeVideo, 2000);
        if (!compositeVideo.videoWidth || !compositeVideo.videoHeight) {
          throw new CaptureError("The live screen-and-camera preview could not initialize.");
        }
        renderVideo = compositeVideo;
      }

      const { canvas, renderFrame } = drawCaptionFrame(source !== "camera", renderVideo);
      renderFrame();
      // A worker-driven ticker keeps drawing while you're in another tab or window.
      drawTickerStop.current = createFrameTicker(30, renderFrame);

      const outputStream = canvas.captureStream(30);
      composedStream = outputStream;
      stream.getAudioTracks().forEach((track) => outputStream.addTrack(track));
      const recorder = new MediaRecorder(outputStream, { mimeType: format.mimeType });
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => setMediaError("The browser could not finish this recording. Try again or use another browser.");
      recorder.onstop = async () => {
        stopDrawLoop();
        const recognitionDrain = recognitionDrainRef.current;
        if (recognitionDrain) {
          const recognitionEnded = await waitForRecognitionEnd(recognitionDrain, 3000);
          recognitionDrainRef.current = null;
          if (!recognitionEnded && recognitionRef.current) {
            recognitionEnabled.current = false;
            const unfinishedText = pendingRecognitionText.current.trim();
            if (unfinishedText) {
              commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, currentRecordingTime());
            }
            pendingRecognitionText.current = "";
            pendingRecognitionStart.current = null;
            pendingRecognitionEnd.current = null;
            recognitionRef.current = null;
          }
        }
        setInterimCaption(null);
        releaseCaptureSession();
        const recording = new Blob(chunks, { type: recorder.mimeType || format.mimeType });
        if (recording.size > 0) {
          const sourceBlob = await sourceRecording;
          const savedRecording: RecordedVideo = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            blob: recording,
            previewUrl: URL.createObjectURL(recording),
            ...(sourceBlob.size > 0 ? {
              sourceBlob,
              sourcePreviewUrl: URL.createObjectURL(sourceBlob),
            } : {}),
            captions: [...captionsRef.current],
            captionStyle: captionStyleRef.current,
            videoFilter: videoFilterRef.current,
            durationSeconds: recordedDuration.current,
            recordingSource: source,
            orientation: source === "camera" ? "portrait" : session.orientation,
            createdAt: Date.now(),
          };
          recordingsRef.current = [savedRecording, ...recordingsRef.current];
          setRecordings(recordingsRef.current);
          try {
            await saveRecording(savedRecording);
            setRecordingsSaveError("");
          } catch (error) {
            const message = `This recording is available for this tab, but could not be saved for future visits: ${describeStorageError(error)}`;
            setRecordingsSaveError(message);
            setMediaError(message);
          }
          if (sourceBlob.size > 0 && (liveCaptionsEnabledRef.current || !recognitionSupported || onRecordingSaved)) {
            // Not awaited: the video is ready now and the transcript is upgraded when Whisper finishes.
            void upgradeTranscript(savedRecording, sourceBlob, sourceLanguageRef.current);
          }
          onRecordingSaved?.(savedRecording);
        } else {
          setMediaError("The browser produced an empty recording. Try another format or browser.");
        }
        outputStream.getTracks().forEach((track) => track.stop());
        setCaptureState("idle");
        setCaption("");
      };

      // Start both recorders and the caption clock together so caption times match the editable source video.
      sourceRecorder.start(500);
      recorder.start(500);
      recordingStartedAt.current = performance.now();
      recordedElapsed.current = 0;
      recordingActive.current = true;
      speechCursor.current = 0;
      voiceActivityRef.current?.stop();
      voiceActivityRef.current = createVoiceActivityTracker(stream, currentRecordingTime);
      pendingRecognitionText.current = "";
      pendingRecognitionStart.current = null;
      pendingRecognitionEnd.current = null;
      captionsRef.current = [];
      setCaptions([]);
      setCaption("");
      setInterimCaption(null);
      setElapsedSeconds(0);
      setCaptureState("recording");
      if (liveCaptionsEnabledRef.current) startRecognition();
      if (elapsedTimer.current !== null) window.clearInterval(elapsedTimer.current);
      elapsedTimer.current = window.setInterval(() => {
        if (recordingActive.current) setElapsedSeconds(currentRecordingTime());
      }, 100);
    } catch (error) {
      stopDrawLoop();
      releaseCaptureSession();
      composedStream?.getTracks().forEach((track) => track.stop());
      if (sourceRecorderRef.current?.state === "recording") sourceRecorderRef.current.stop();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (videoRef.current?.srcObject === sourceStream) {
        videoRef.current.srcObject = null;
        videoRef.current.load();
      }
      setCaptureState("idle");
      recordingActive.current = false;
      if (elapsedTimer.current !== null) {
        window.clearInterval(elapsedTimer.current);
        elapsedTimer.current = null;
      }
      setMediaError(
        error instanceof CaptureError
          ? error.message
          : error instanceof Error
          ? error.name === "NotAllowedError"
            ? "Camera or microphone permission was denied. Allow access in your browser and try again."
            : `Could not start recording: ${error.message}`
          : "Could not start recording.",
      );
    }
  }, [cameraZoom, commitRecognizedCaption, currentRecordingTime, drawCaptionFrame, recordingFormat, recordingSource, releaseCaptureSession, recognitionSupported, startRecognition, stopDrawLoop, upgradeTranscript]);

  const pauseRecording = useCallback(() => {
    if (recorderRef.current?.state !== "recording" || sourceRecorderRef.current?.state !== "recording") {
      setMediaError("The recording could not be paused. Stop and start a new recording.");
      return;
    }

    const recorder = recorderRef.current;
    const sourceRecorder = sourceRecorderRef.current;
    try {
      recorder.pause();
      sourceRecorder.pause();
    } catch (error) {
      if (recorder.state === "paused") recorder.resume();
      if (sourceRecorder.state === "paused") sourceRecorder.resume();
      setMediaError(error instanceof Error ? `Could not pause recording: ${error.message}` : "Could not pause recording.");
      return;
    }

    const pausedAt = currentRecordingTime();
    recordedElapsed.current = pausedAt;
    recordingActive.current = false;
    setElapsedSeconds(pausedAt);
    if (elapsedTimer.current !== null) {
      window.clearInterval(elapsedTimer.current);
      elapsedTimer.current = null;
    }

    voiceActivityRef.current?.stop();
    voiceActivityRef.current = null;
    if (recognitionRestartTimer.current !== null) {
      window.clearTimeout(recognitionRestartTimer.current);
      recognitionRestartTimer.current = null;
    }
    const recognition = recognitionRef.current;
    if (recognition && recognitionEnabled.current) {
      recognition.stop();
    } else {
      recognitionEnabled.current = false;
      const unfinishedText = pendingRecognitionText.current.trim();
      if (unfinishedText) {
        commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, pausedAt);
      }
      pendingRecognitionText.current = "";
      pendingRecognitionStart.current = null;
      pendingRecognitionEnd.current = null;
      setCaption("");
      setInterimCaption(null);
    }
    setCaptureState("paused");
  }, [commitRecognizedCaption, currentRecordingTime]);

  const resumeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    const sourceRecorder = sourceRecorderRef.current;
    const stream = streamRef.current;
    if (recorder?.state !== "paused" || sourceRecorder?.state !== "paused" || !stream) {
      setMediaError("The recording could not be resumed. Stop and start a new recording.");
      return;
    }

    let recorderResumed = false;
    let sourceRecorderResumed = false;
    try {
      recorder.resume();
      recorderResumed = true;
      sourceRecorder.resume();
      sourceRecorderResumed = true;
    } catch (error) {
      if (recorderResumed) recorder.pause();
      if (sourceRecorderResumed) sourceRecorder.pause();
      setMediaError(error instanceof Error ? `Could not resume recording: ${error.message}` : "Could not resume recording.");
      return;
    }

    recordingStartedAt.current = performance.now();
    recordingActive.current = true;
    voiceActivityRef.current = createVoiceActivityTracker(stream, currentRecordingTime);
    setCaptureState("recording");
    if (liveCaptionsEnabledRef.current) startRecognition();
    if (elapsedTimer.current !== null) window.clearInterval(elapsedTimer.current);
    elapsedTimer.current = window.setInterval(() => {
      if (recordingActive.current) setElapsedSeconds(currentRecordingTime());
    }, 100);
  }, [currentRecordingTime, startRecognition]);

  const stopRecording = useCallback(() => {
    const totalDuration = currentRecordingTime();
    recordedElapsed.current = totalDuration;
    recordingActive.current = false;
    recordedDuration.current = totalDuration;
    setElapsedSeconds(recordedDuration.current);
    if (elapsedTimer.current !== null) {
      window.clearInterval(elapsedTimer.current);
      elapsedTimer.current = null;
    }
    if (recognitionRestartTimer.current !== null) {
      window.clearTimeout(recognitionRestartTimer.current);
      recognitionRestartTimer.current = null;
    }
    voiceActivityRef.current?.stop();
    voiceActivityRef.current = null;
    const recognition = recognitionRef.current;
    if (recognition && recognitionEnabled.current) {
      recognitionDrainRef.current = new Promise<void>((resolve) => {
        const onend = recognition.onend;
        recognition.onend = () => {
          try {
            onend?.();
          } finally {
            resolve();
          }
        };
      });
      recognition.stop();
    } else {
      recognitionEnabled.current = false;
      const unfinishedText = pendingRecognitionText.current.trim();
      if (unfinishedText) {
        commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, totalDuration);
      }
      pendingRecognitionText.current = "";
      pendingRecognitionStart.current = null;
      pendingRecognitionEnd.current = null;
    }
    setInterimCaption(null);
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      setCaptureState("stopping");
      recorder.stop();
    }
    if (sourceRecorderRef.current && sourceRecorderRef.current.state !== "inactive") sourceRecorderRef.current.stop();
    if (!recorder || recorder.state === "inactive") {
      recognitionDrainRef.current = null;
      if (recognitionRef.current) {
        recognitionEnabled.current = false;
        const unfinishedText = pendingRecognitionText.current.trim();
        if (unfinishedText) {
          commitRecognizedCaption(unfinishedText, pendingRecognitionStart.current, totalDuration);
        }
        pendingRecognitionText.current = "";
        pendingRecognitionStart.current = null;
        pendingRecognitionEnd.current = null;
        recognitionRef.current = null;
      }
      releaseCaptureSession();
    }
  }, [commitRecognizedCaption, currentRecordingTime, releaseCaptureSession]);
  stopRecordingRef.current = stopRecording;

  const updateCaptionText = useCallback((id: number, text: string) => {
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, text, translation: undefined, translationLanguage: undefined } : item
    )));
  }, []);

  const loadCaptions = useCallback((items: Caption[]) => {
    loadedCaptionsRef.current = items;
    const restoredCaptions = items.map((item) => ({ ...item }));
    setCaptions(restoredCaptions);
    setCaption("");
  }, []);

  const updateCaptionTiming = useCallback((id: number, start: number, end: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const safeStart = Math.max(0, start);
    const safeEnd = Math.max(safeStart + MIN_CAPTION_DURATION, end);
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, start: safeStart, end: safeEnd } : item
    )));
  }, []);

  const splitCaption = useCallback((id: number, at: number) => {
    const target = captionsRef.current.find((item) => item.id === id);
    if (!target || at <= target.start || at >= target.end) return;
    if (at - target.start < 0.05 || target.end - at < 0.05) return;
    const words = target.text.trim().split(/\s+/).filter(Boolean);
    const fraction = (at - target.start) / (target.end - target.start);
    const splitAt = Math.max(1, Math.min(words.length - 1, Math.round(words.length * fraction)));
    // Single-word captions are duplicated on both sides of the cut, like a text clip split.
    const firstText = words.length < 2 ? target.text : words.slice(0, splitAt).join(" ");
    const secondText = words.length < 2 ? target.text : words.slice(splitAt).join(" ");
    const secondId = Date.now() + Math.random();
    setCaptions((current) => current.flatMap((item) => item.id === id
      ? [
          { ...item, text: firstText, end: at, translation: undefined, translationLanguage: undefined },
          { id: secondId, text: secondText, start: at, end: target.end, ...(target.voiceShift ? { voiceShift: target.voiceShift } : {}) },
        ]
      : [item]));
    return secondId;
  }, []);

  /** Runs saves and reverts one after another, so a save that was already under way can't bring reverted edits back. */
  const editWritesRef = useRef<Promise<unknown>>(Promise.resolve());
  const queueEditWrite = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const result = editWritesRef.current.then(task);
    editWritesRef.current = result.catch(() => undefined);
    return result;
  }, []);

  const persistRecordingEdits = useCallback((recordingId: string, latest: RecordedVideoEdits): Promise<boolean> => queueEditWrite(async () => {
    const stored = recordingsRef.current.find((recording) => recording.id === recordingId);
    if (!stored) return false;
    // Opening a recording saves it again unchanged, which shouldn't count as a new edit.
    const unchanged = stored.edits && editSignature(stored.edits) === editSignature(latest);
    const edits = { ...latest, savedAt: unchanged ? stored.edits?.savedAt : Date.now() };
    try {
      await saveRecordingEditsToStorage(recordingId, edits);
      const currentIndex = recordingsRef.current.findIndex((recording) => recording.id === recordingId);
      if (currentIndex === -1) {
        await deleteSavedRecording(recordingId);
        return false;
      }

      const updated = [...recordingsRef.current];
      updated[currentIndex] = { ...updated[currentIndex], edits };
      recordingsRef.current = updated;
      setRecordings(updated);
      setRecordingsSaveError("");
      setMediaError((current) => current.startsWith("Could not save local edits:") ? "" : current);
      return true;
    } catch (error) {
      const message = `Could not save local edits: ${describeStorageError(error)}`;
      setRecordingsSaveError(message);
      setMediaError(message);
      return false;
    }
  }), [queueEditWrite]);

  /** Removes every edit, including added clips, and goes back to the recording as it was made. */
  const revertRecording = useCallback((recordingId: string): Promise<{ ok: true } | { ok: false; message: string }> => queueEditWrite(async () => {
    const current = recordingsRef.current.find((recording) => recording.id === recordingId);
    if (!current) return { ok: false, message: "This recording is no longer available." };
    const { edits: _edits, characterSwap: _swap, voiceFit: _fit, originalSource, ...kept } = current;
    const reverted: RecordedVideo = originalSource ? {
      ...kept,
      sourceBlob: originalSource.blob,
      sourcePreviewUrl: originalSource.blob && URL.createObjectURL(originalSource.blob),
      durationSeconds: originalSource.durationSeconds,
    } : kept;
    try {
      await saveRevertedRecording(reverted);
    } catch (error) {
      if (originalSource && reverted.sourcePreviewUrl) URL.revokeObjectURL(reverted.sourcePreviewUrl);
      return { ok: false, message: `Could not revert the recording: ${describeStorageError(error)}` };
    }
    recordingsRef.current = recordingsRef.current.map((recording) => (recording.id === recordingId ? reverted : recording));
    setRecordings(recordingsRef.current);
    const replacedUrl = originalSource && current.sourcePreviewUrl;
    if (replacedUrl) window.setTimeout(() => URL.revokeObjectURL(replacedUrl), 1000);
    return { ok: true };
  }), [queueEditWrite]);

  /** Swaps the video being edited, for example after joining clips. The originally recorded file is kept. */
  const replaceRecordingSource = useCallback(async (
    recordingId: string, sourceBlob: Blob, sourcePreviewUrl: string, durationSeconds: number,
    /** What is now different from the recorded footage. Leave out when the footage itself is new. */
    changes?: FootageChanges,
  ) => {
    const current = recordingsRef.current.find((recording) => recording.id === recordingId);
    if (!current) return;
    const previousUrl = current.sourcePreviewUrl;
    const before = current.characterSwap ?? current.voiceFit;
    const fromOriginal = before?.fromOriginal ?? !current.originalSource;
    const updated: RecordedVideo = {
      ...current,
      sourceBlob,
      sourcePreviewUrl,
      durationSeconds,
      // Only the first swap replaces the real footage; later ones replace an already joined file.
      originalSource: changes && !changes.character && !changes.voiceFit && before?.fromOriginal
        ? undefined
        : current.originalSource ?? { blob: current.sourceBlob, durationSeconds: current.durationSeconds },
      characterSwap: changes?.character && { ...changes.character, fromOriginal },
      voiceFit: changes?.voiceFit && { ...changes.voiceFit, fromOriginal },
    };
    recordingsRef.current = recordingsRef.current.map((recording) => (recording.id === recordingId ? updated : recording));
    setRecordings(recordingsRef.current);
    if (previousUrl) window.setTimeout(() => URL.revokeObjectURL(previousUrl), 1000);
    try {
      await saveRecording(updated);
    } catch (error) {
      const message = `Could not save the changed video: ${describeStorageError(error)}`;
      setRecordingsSaveError(message);
      setMediaError(message);
    }
  }, []);

  const updateCaptionTranslation = useCallback((id: number, translation: string, language: string) => {
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, translation, translationLanguage: language } : item
    )));
  }, []);

  const clearCaptionTranslations = useCallback(() => {
    setCaptions((current) => current.map(({ translation: _translation, translationLanguage: _language, ...item }) => item));
  }, []);

  const setCaptionTranslationOverlay = useCallback((enabled: boolean, text: string, bilingual = false) => {
    captionTranslationOverlayRef.current = { enabled, text, bilingual };
  }, []);

  const removeCaption = useCallback((id: number) => {
    setCaptions((current) => current.filter((item) => item.id !== id));
  }, []);

  const deleteRecording = useCallback(async (recordingId: string): Promise<DeleteRecordingResult> => {
    if (captureState !== "idle") {
      const message = "Stop recording before deleting the saved video.";
      setMediaError(message);
      return { ok: false, message };
    }
    const recording = recordingsRef.current.find((item) => item.id === recordingId);
    if (!recording) return { ok: false, message: "This recording is no longer available." };
    try {
      await deleteSavedRecording(recordingId);
    } catch (error) {
      const message = `Could not delete the saved recording: ${describeStorageError(error)}`;
      setRecordingsSaveError(message);
      setMediaError(message);
      return { ok: false, message };
    }
    window.setTimeout(() => revokeRecordingUrls(recording), 0);
    recordingsRef.current = recordingsRef.current.filter((item) => item.id !== recordingId);
    setRecordings(recordingsRef.current);
    setRecordingsSaveError("");
    setMediaError((current) => current.startsWith("Could not delete the saved recording:") ? "" : current);
    return { ok: true };
  }, [captureState]);

  useEffect(
    () => () => {
      recordingActive.current = false;
      if (elapsedTimer.current !== null) {
        window.clearInterval(elapsedTimer.current);
        elapsedTimer.current = null;
      }
      recognitionEnabled.current = false;
      if (recognitionRestartTimer.current !== null) {
        window.clearTimeout(recognitionRestartTimer.current);
        recognitionRestartTimer.current = null;
      }
      recognitionRef.current?.stop();
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
      if (sourceRecorderRef.current && sourceRecorderRef.current.state !== "inactive") {
        sourceRecorderRef.current.onstop = null;
        sourceRecorderRef.current.stop();
      }
      recordingsRef.current.forEach((recording) => URL.revokeObjectURL(recording.previewUrl));
      recordingsRef.current.forEach((recording) => {
        if (recording.sourcePreviewUrl) URL.revokeObjectURL(recording.sourcePreviewUrl);
      });
      recordingsRef.current = [];
      streamRef.current?.getTracks().forEach((track) => track.stop());
      compositorVideoRef.current?.pause();
      if (compositorVideoRef.current) compositorVideoRef.current.srcObject = null;
      compositorVideoRef.current = null;
      captureSessionRef.current?.stop();
      stopDrawLoop();
    },
    [stopDrawLoop],
  );

  return {
    videoRef,
    captureState,
    captions,
    caption,
    interimCaption,
    sourceLanguage,
    setSourceLanguage: (language: string) => {
      setSourceLanguage(language);
      sourceLanguageRef.current = language;
      if (recognitionRef.current) recognitionRef.current.lang = language;
    },
    captionStyle,
    setCaptionStyle,
    captionCustomization,
    setCaptionCustomization,
    videoFilter,
    setVideoFilter,
    elapsedSeconds,
    mediaError,
    setMediaError,
    recordings,
    isRecordingsLoading,
    recordingsLoadError,
    recordingsSaveError,
    persistRecordingEdits,
    replaceRecordingSource,
    revertRecording,
    loadPersistedRecordings,
    recordingFormat,
    liveCaptionsEnabled,
    setLiveCaptionsEnabled,
    setRecordingFormat,
    recordingSource,
    setRecordingSource,
    cameraZoom,
    setCameraZoom,
    cameraCorner,
    setCameraCorner,
    cameraPosition,
    setCameraPosition,
    cameraPreviewStream,
    captureOrientation,
    screenCaptureSupported,
    availableRecordingFormats,
    recognitionSupported,
    isTranscribing: pendingTranscriptions > 0,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    addCaption,
    loadCaptions,
    updateCaptionText,
    updateCaptionTiming,
    splitCaption,
    updateCaptionTranslation,
    clearCaptionTranslations,
    setCaptionTranslationOverlay,
    removeCaption,
    deleteRecording,
  };
}