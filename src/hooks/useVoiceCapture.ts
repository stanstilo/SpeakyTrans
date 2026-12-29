import { useCallback, useEffect, useRef, useState } from "react";
import type { Caption } from "../types";
import { resolveMediaDuration } from "../lib/mediaDuration";
import { transcribeRecording } from "../lib/transcribe";
import { getAudioMimeType } from "./useVoiceoverTrack";

/** `start` is where the playhead was when recording began, or null to follow the playhead. */
export type VoiceTake = { file: File; url: string; duration: number; start: number | null };
export type VoiceCaptureStatus = "idle" | "starting" | "recording" | "transcribing" | "ready";

const MIN_TAKE_SECONDS = 0.3;

/** Records (or opens) a voice on its own and writes its transcript. Nothing reaches the timeline until it is added. */
export function useVoiceCapture(language: string) {
  const [status, setStatus] = useState<VoiceCaptureStatus>("idle");
  const [take, setTake] = useState<VoiceTake | null>(null);
  const [captions, setCaptions] = useState<Caption[]>([]);
  const [error, setError] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const takeRef = useRef<VoiceTake | null>(null);
  /** Increases whenever earlier work (a permission prompt, a transcription) no longer matters. */
  const requestRef = useRef(0);
  const startedAtRef = useRef(0);
  const timelineStartRef = useRef<number | null>(null);
  const languageRef = useRef(language);
  languageRef.current = language;

  const releaseMicrophone = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  const replaceTake = useCallback((next: VoiceTake | null) => {
    if (takeRef.current) URL.revokeObjectURL(takeRef.current.url);
    takeRef.current = next;
    setTake(next);
    setCaptions([]);
  }, []);

  const transcribe = useCallback(async () => {
    const current = takeRef.current;
    if (!current) return;
    const request = ++requestRef.current;
    setStatus("transcribing");
    setError("");
    setCaptions([]);
    try {
      const result = await transcribeRecording(current.file, languageRef.current);
      if (request !== requestRef.current) return;
      setCaptions(result);
      if (!result.length) setError("No speech was recognized. Check the spoken language, then try again.");
    } catch (caught) {
      if (request !== requestRef.current) return;
      setError(`Could not write the transcript: ${caught instanceof Error ? caught.message : "unknown error"}. You can still use the voice.`);
    }
    setStatus("ready");
  }, []);

  const start = useCallback(async (timelineStart: number) => {
    if (recorderRef.current) return;
    setError("");
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voice recording is not supported in this browser.");
      return;
    }
    const request = ++requestRef.current;
    const idleStatus = takeRef.current ? "ready" : "idle";
    setStatus("starting");
    try {
      // Ask the browser to keep the voice and reduce everything else.
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (request !== requestRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const mimeType = getAudioMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: BlobPart[] = [];
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        const duration = (performance.now() - startedAtRef.current) / 1000;
        releaseMicrophone();
        if (request !== requestRef.current) return;
        const type = (recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunks, { type });
        if (!blob.size || duration < MIN_TAKE_SECONDS) {
          setStatus(idleStatus);
          setError("That recording was too short. Record a little longer and try again.");
          return;
        }
        const file = new File([blob], `voice-recording.${type.includes("mp4") ? "m4a" : "webm"}`, { type });
        replaceTake({ file, url: URL.createObjectURL(file), duration, start: timelineStartRef.current });
        void transcribe();
      };
      recorder.start(250);
      startedAtRef.current = performance.now();
      timelineStartRef.current = Math.max(0, timelineStart);
      setStatus("recording");
    } catch (caught) {
      releaseMicrophone();
      if (request !== requestRef.current) return;
      setStatus(idleStatus);
      setError(caught instanceof Error && caught.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access to record your voice."
        : `Could not start recording: ${caught instanceof Error ? caught.message : "unknown error"}`);
    }
  }, [releaseMicrophone, replaceTake, transcribe]);

  const stop = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  /** Forgets where recording began, so the take is added at the playhead. */
  const clearStart = useCallback(() => {
    timelineStartRef.current = null;
    if (!takeRef.current || takeRef.current.start === null) return;
    takeRef.current = { ...takeRef.current, start: null };
    setTake(takeRef.current);
  }, []);

  const discard = useCallback(() => {
    requestRef.current += 1;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseMicrophone();
    replaceTake(null);
    setError("");
    setStatus("idle");
  }, [releaseMicrophone, replaceTake]);

  const open = useCallback(async (file: File) => {
    if (recorderRef.current) return;
    setError("");
    if (!file.type.startsWith("audio/")) {
      setError("Choose an audio file, such as MP3, M4A or WAV.");
      return;
    }
    const request = ++requestRef.current;
    const url = URL.createObjectURL(file);
    try {
      const audio = new Audio();
      await new Promise<void>((resolve, reject) => {
        audio.onloadedmetadata = () => resolve();
        audio.onerror = () => reject(new Error("This audio file could not be opened."));
        audio.src = url;
      });
      const duration = await resolveMediaDuration(audio);
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("This audio file has no playable length.");
      if (request !== requestRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      replaceTake({ file, url, duration, start: null });
      void transcribe();
    } catch (caught) {
      URL.revokeObjectURL(url);
      if (request === requestRef.current) {
        setStatus(takeRef.current ? "ready" : "idle");
        setError(caught instanceof Error ? caught.message : "This audio file could not be opened.");
      }
    }
  }, [replaceTake, transcribe]);

  useEffect(() => () => {
    requestRef.current += 1;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    if (takeRef.current) URL.revokeObjectURL(takeRef.current.url);
  }, []);

  return { status, take, captions, error, streamRef, startedAtRef, start, stop, clearStart, discard, open, transcribe };
}

export type VoiceCapture = ReturnType<typeof useVoiceCapture>;
