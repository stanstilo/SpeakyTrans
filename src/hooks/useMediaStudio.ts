import { useCallback, useEffect, useRef, useState } from "react";
import type {
  Caption,
  CaptionStyle,
  RecordedVideo,
  SpeechRecognition,
  SpeechRecognitionConstructor,
  SpeechRecognitionEvent,
  VideoFilter,
} from "../types";
import { getSupportedRecordingFormats, type VideoFormat } from "../lib/videoFormats";

type CaptureState = "idle" | "starting" | "recording" | "stopping";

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

function estimateSpeechDuration(text: string): number {
  return Math.max(0.5, text.trim().split(/\s+/).length * 0.32);
}

export function useMediaStudio() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sourceRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognition | null>(null);
  const animationRef = useRef<number | null>(null);
  const elapsedTimer = useRef<number | null>(null);
  const recordingStartedAt = useRef(0);
  const recordingActive = useRef(false);
  const recognitionEnabled = useRef(false);
  const recognitionRestartTimer = useRef<number | null>(null);
  const recognitionRetryAttempt = useRef(0);
  const pendingRecognitionText = useRef("");
  const pendingRecognitionStart = useRef<number | null>(null);
  const pendingRecognitionEnd = useRef<number | null>(null);
  const recognitionErrorShown = useRef(false);
  const recordingsRef = useRef<RecordedVideo[]>([]);
  const recognitionSupported = Boolean(getRecognitionConstructor());
  const availableRecordingFormats = getSupportedRecordingFormats();
  const preferredFormat = availableRecordingFormats.find((format) => format.id === "mp4")?.id
    ?? availableRecordingFormats[0]?.id
    ?? "webm";

  const [captureState, setCaptureState] = useState<CaptureState>("idle");
  const [caption, setCaption] = useState("");
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [sourceLanguage, setSourceLanguage] = useState("en-US");
  const sourceLanguageRef = useRef(sourceLanguage);
  sourceLanguageRef.current = sourceLanguage;
  const [captionStyle, setCaptionStyle] = useState<CaptionStyle>("highlight");
  const [videoFilter, setVideoFilter] = useState<VideoFilter>("none");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [mediaError, setMediaError] = useState("");
  const [recordings, setRecordings] = useState<RecordedVideo[]>([]);
  const [recordingFormat, setRecordingFormat] = useState<VideoFormat>(preferredFormat);

  const captionsRef = useRef(captions);
  const currentCaptionRef = useRef(caption);
  const captionTranslationOverlayRef = useRef({ enabled: false, text: "" });
  const captionStyleRef = useRef(captionStyle);
  const videoFilterRef = useRef(videoFilter);
  captionsRef.current = captions;
  currentCaptionRef.current = caption;
  captionStyleRef.current = captionStyle;
  videoFilterRef.current = videoFilter;

  const addCaption = useCallback((text: string, start: number, end: number) => {
    const cleanText = text.trim();
    if (!cleanText) return;
    setCaptions((current) => [
      ...current,
      { id: Date.now() + Math.random(), text: cleanText, start, end: Math.max(start + 0.25, end) },
    ]);
  }, []);

  const stopDrawLoop = useCallback(() => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
  }, []);

  const startRecognition = useCallback(() => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      recognitionEnabled.current = false;
      setMediaError("Live captions are not supported in this browser. Try a recent version of Chrome or Edge.");
      return;
    }

    recognitionEnabled.current = true;
    recognitionRetryAttempt.current = 0;
    recognitionErrorShown.current = false;

    const scheduleRestart = (startSession: () => void) => {
      if (!recordingActive.current || !recognitionEnabled.current || recognitionRestartTimer.current !== null) return;
      const delay = Math.min(250 * (2 ** recognitionRetryAttempt.current), 4000);
      recognitionRetryAttempt.current += 1;
      recognitionRestartTimer.current = window.setTimeout(() => {
        recognitionRestartTimer.current = null;
        if (recordingActive.current && recognitionEnabled.current) startSession();
      }, delay);
    };

    const startSession = () => {
      if (!recordingActive.current || !recognitionEnabled.current) return;
      const recognition = new Recognition();
      const finalizedResults = new Set<number>();
      const resultStartedAt = new Map<number, number>();
      const resultUpdatedAt = new Map<number, number>();
      recognition.lang = sourceLanguageRef.current;
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = (event: SpeechRecognitionEvent) => {
        const interim: string[] = [];
        let interimStart: number | null = null;
        let interimEnd: number | null = null;
        let receivedFinal = false;
        const observedAt = elapsedSince(recordingStartedAt.current);
        for (let index = 0; index < event.results.length; index += 1) {
          const result = event.results[index];
          const text = result[0]?.transcript?.trim() ?? "";
          if (!text) continue;
          if (result.isFinal) {
            if (!finalizedResults.has(index)) {
              finalizedResults.add(index);
              const end = resultUpdatedAt.get(index) ?? observedAt;
              const start = resultStartedAt.get(index) ?? Math.max(0, end - estimateSpeechDuration(text));
              addCaption(text, start, end);
              resultStartedAt.delete(index);
              resultUpdatedAt.delete(index);
              receivedFinal = true;
            }
          } else {
            const start = resultStartedAt.get(index) ?? observedAt;
            resultStartedAt.set(index, start);
            if (index >= event.resultIndex || !resultUpdatedAt.has(index)) resultUpdatedAt.set(index, observedAt);
            interimStart = interimStart === null ? start : Math.min(interimStart, start);
            const end = resultUpdatedAt.get(index) ?? observedAt;
            interimEnd = interimEnd === null ? end : Math.max(interimEnd, end);
            interim.push(text);
          }
        }
        pendingRecognitionText.current = interim.join(" ").trim();
        pendingRecognitionStart.current = interimStart;
        pendingRecognitionEnd.current = interimEnd;
        setCaption(pendingRecognitionText.current);
        if (receivedFinal || pendingRecognitionText.current) recognitionRetryAttempt.current = 0;
        if (recognitionErrorShown.current && (receivedFinal || pendingRecognitionText.current)) {
          recognitionErrorShown.current = false;
          setMediaError("");
        }
      };
      recognition.onerror = (event) => {
        const error = event.error;
        if (!error || error === "no-speech" || error === "aborted") return;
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
          if (recognitionRestartTimer.current !== null) {
            window.clearTimeout(recognitionRestartTimer.current);
            recognitionRestartTimer.current = null;
          }
        }
      };
      recognition.onend = () => {
        if (recognitionRef.current === recognition) recognitionRef.current = null;
        const unfinishedText = pendingRecognitionText.current.trim();
        if (unfinishedText) {
          const end = pendingRecognitionEnd.current ?? elapsedSince(recordingStartedAt.current);
          const start = pendingRecognitionStart.current ?? Math.max(0, end - estimateSpeechDuration(unfinishedText));
          addCaption(unfinishedText, start, end);
          pendingRecognitionText.current = "";
          pendingRecognitionStart.current = null;
          pendingRecognitionEnd.current = null;
          setCaption("");
        }
        if (recordingActive.current && recognitionEnabled.current) scheduleRestart(startSession);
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
  }, [addCaption]);

  const drawCaptionFrame = useCallback(() => {
    const video = videoRef.current;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not create a video export canvas.");

    const width = 720;
    const height = 1280;
    canvas.width = width;
    canvas.height = height;

    const renderFrame = () => {
      context.fillStyle = "#19191c";
      context.fillRect(0, 0, width, height);
      if (video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        const scale = Math.max(width / video.videoWidth, height / video.videoHeight);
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

      const currentTime = elapsedSince(recordingStartedAt.current);
      let activeCaption: Caption | undefined;
      captionsRef.current.forEach((item) => {
        if (currentTime >= item.start && currentTime <= item.end) activeCaption = item;
      });
      const translationOverlay = captionTranslationOverlayRef.current;
      const text = translationOverlay.enabled
        ? translationOverlay.text
        : currentCaptionRef.current || activeCaption?.text || "";
      if (!text.trim()) return;
      const scaleFactor = width / 1280;
      const style = captionStyleRef.current;
      const fontSize = Math.max(20, Math.round(width * 0.044));
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `700 ${fontSize}px Arial, sans-serif`;
      const maxWidth = width * 0.82;
      const words = text.split(/\s+/);
      const lines: string[] = [];
      let line = "";
      words.forEach((word) => {
        const next = line ? `${line} ${word}` : word;
        if (context.measureText(next).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else line = next;
      });
      if (line) lines.push(line);
      const lineHeight = fontSize * 1.24;
      const boxWidth = Math.min(maxWidth + 44 * scaleFactor, width - 32);
      const boxHeight = lines.length * lineHeight + 24 * scaleFactor;
      const boxX = (width - boxWidth) / 2;
      const boxY = height * 0.78 - boxHeight / 2;

      if (style !== "minimal") {
        context.fillStyle = style === "highlight" ? "#b8a4ff" : "rgba(12, 12, 14, .78)";
        context.beginPath();
        context.roundRect(boxX, boxY, boxWidth, boxHeight, 14 * scaleFactor);
        context.fill();
      }
      context.fillStyle = style === "highlight" ? "#1c1830" : "#ffffff";
      lines.forEach((captionLine, index) => {
        context.fillText(captionLine, width / 2, boxY + 12 * scaleFactor + lineHeight * (index + 0.5), maxWidth);
      });
    };

    return { canvas, renderFrame };
  }, []);

  const startRecording = useCallback(async () => {
    const format = getSupportedRecordingFormats().find((item) => item.id === recordingFormat);
    if (!format) {
      setMediaError("This browser cannot record the selected video format. Choose another format or update your browser.");
      return;
    }

    setCaptureState("starting");
    setMediaError("");

    let composedStream: MediaStream | null = null;
    let sourceStream: MediaStream | null = null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      sourceStream = stream;
      streamRef.current = stream;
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
      sourceRecorder.onerror = () => setMediaError("The browser could not preserve the clean camera source for editing.");
      sourceRecorder.onstop = () => {
        resolveSourceRecording(new Blob(sourceChunks, { type: sourceRecorder.mimeType || format.mimeType }));
        sourceRecorderRef.current = null;
      };
      sourceRecorder.start(500);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const { canvas, renderFrame } = drawCaptionFrame();
      renderFrame();
      const loop = () => {
        renderFrame();
        animationRef.current = requestAnimationFrame(loop);
      };
      animationRef.current = requestAnimationFrame(loop);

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
            createdAt: Date.now(),
          };
          recordingsRef.current = [savedRecording, ...recordingsRef.current];
          setRecordings(recordingsRef.current);
        } else {
          setMediaError("The browser produced an empty recording. Try another format or browser.");
        }
        outputStream.getTracks().forEach((track) => track.stop());
        setCaptureState("idle");
        setCaption("");
      };

      recordingStartedAt.current = performance.now();
      recorder.start(500);
      recordingActive.current = true;
      pendingRecognitionText.current = "";
      pendingRecognitionStart.current = null;
      pendingRecognitionEnd.current = null;
      setCaptions([]);
      setCaption("");
      setElapsedSeconds(0);
      setCaptureState("recording");
      startRecognition();
      if (elapsedTimer.current !== null) window.clearInterval(elapsedTimer.current);
      elapsedTimer.current = window.setInterval(() => {
        if (recordingActive.current) setElapsedSeconds(elapsedSince(recordingStartedAt.current));
      }, 100);
    } catch (error) {
      stopDrawLoop();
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
        error instanceof Error
          ? error.name === "NotAllowedError"
            ? "Camera or microphone permission was denied. Allow access in your browser and try again."
            : `Could not start recording: ${error.message}`
          : "Could not start recording.",
      );
    }
  }, [drawCaptionFrame, recordingFormat, startRecognition, stopDrawLoop]);

  const stopRecording = useCallback(() => {
    recordingActive.current = false;
    setElapsedSeconds(elapsedSince(recordingStartedAt.current));
    if (elapsedTimer.current !== null) {
      window.clearInterval(elapsedTimer.current);
      elapsedTimer.current = null;
    }
    recognitionEnabled.current = false;
    if (recognitionRestartTimer.current !== null) {
      window.clearTimeout(recognitionRestartTimer.current);
      recognitionRestartTimer.current = null;
    }
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    recognition?.stop();
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") {
      setCaptureState("stopping");
      recorder.stop();
    }
    if (sourceRecorderRef.current?.state === "recording") sourceRecorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const updateCaptionText = useCallback((id: number, text: string) => {
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, text, translation: undefined, translationLanguage: undefined } : item
    )));
  }, []);

  const loadCaptions = useCallback((items: Caption[]) => {
    const restoredCaptions = items.map((item) => ({ ...item }));
    setCaptions(restoredCaptions);
    setCaption("");
  }, []);

  const updateCaptionTiming = useCallback((id: number, start: number, end: number) => {
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const safeStart = Math.max(0, start);
    const safeEnd = Math.max(safeStart + 0.25, end);
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, start: safeStart, end: safeEnd } : item
    )));
  }, []);

  const splitCaption = useCallback((id: number, at: number) => {
    const target = captionsRef.current.find((item) => item.id === id);
    if (!target || at <= target.start || at >= target.end) return;
    const words = target.text.trim().split(/\s+/);
    if (words.length < 2) {
      setMediaError("Add at least two words before splitting a caption.");
      return;
    }
    const fraction = (at - target.start) / (target.end - target.start);
    const splitAt = Math.max(1, Math.min(words.length - 1, Math.round(words.length * fraction)));
    const firstText = words.slice(0, splitAt).join(" ");
    const secondText = words.slice(splitAt).join(" ");
    setCaptions((current) => current.flatMap((item) => item.id === id
      ? [
          { ...item, text: firstText, end: at, translation: undefined, translationLanguage: undefined },
          { id: Date.now() + Math.random(), text: secondText, start: at, end: target.end },
        ]
      : [item]));
  }, []);

  const updateCaptionTranslation = useCallback((id: number, translation: string, language: string) => {
    setCaptions((current) => current.map((item) => (
      item.id === id ? { ...item, translation, translationLanguage: language } : item
    )));
  }, []);

  const clearCaptionTranslations = useCallback(() => {
    setCaptions((current) => current.map(({ translation: _translation, translationLanguage: _language, ...item }) => item));
  }, []);

  const setCaptionTranslationOverlay = useCallback((enabled: boolean, text: string) => {
    captionTranslationOverlayRef.current = { enabled, text };
  }, []);

  const removeCaption = useCallback((id: number) => {
    setCaptions((current) => current.filter((item) => item.id !== id));
  }, []);

  const deleteRecording = useCallback((recordingId: string) => {
    if (captureState !== "idle") {
      setMediaError("Stop recording before deleting the saved video.");
      return;
    }
    const recording = recordingsRef.current.find((item) => item.id === recordingId);
    if (!recording) return;
    window.setTimeout(() => URL.revokeObjectURL(recording.previewUrl), 0);
    if (recording.sourcePreviewUrl) {
      const sourcePreviewUrl = recording.sourcePreviewUrl;
      window.setTimeout(() => URL.revokeObjectURL(sourcePreviewUrl), 0);
    }
    recordingsRef.current = recordingsRef.current.filter((item) => item.id !== recordingId);
    setRecordings(recordingsRef.current);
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
      stopDrawLoop();
    },
    [stopDrawLoop],
  );

  return {
    videoRef,
    captureState,
    captions,
    caption,
    sourceLanguage,
    setSourceLanguage: (language: string) => {
      setSourceLanguage(language);
      sourceLanguageRef.current = language;
      if (recognitionRef.current) recognitionRef.current.lang = language;
    },
    captionStyle,
    setCaptionStyle,
    videoFilter,
    setVideoFilter,
    elapsedSeconds,
    mediaError,
    setMediaError,
    recordings,
    recordingFormat,
    setRecordingFormat,
    availableRecordingFormats,
    recognitionSupported,
    startRecording,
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
