import { useCallback, useEffect, useRef, useState } from "react";
import type { PersistedVoiceoverTrack, VoiceoverClip, VoiceoverTrack } from "../types";
import { createId } from "../lib/timeline";
import { resolveMediaDuration } from "../lib/mediaDuration";

export function getAudioMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
    .find((mimeType) => MediaRecorder.isTypeSupported(mimeType));
}

export function useVoiceoverTrack() {
  const [track, setTrack] = useState<VoiceoverTrack | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState("");
  const trackRef = useRef<VoiceoverTrack | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startedAtRef = useRef(0);
  const timelineStartRef = useRef(0);
  const chunksRef = useRef<BlobPart[]>([]);

  const replaceTrack = useCallback((next: VoiceoverTrack) => {
    if (trackRef.current) URL.revokeObjectURL(trackRef.current.previewUrl);
    const updated = { ...next, muted: next.muted ?? false };
    trackRef.current = updated;
    setTrack(updated);
  }, []);

  const startRecording = useCallback(async (start: number) => {
    if (recorderRef.current?.state === "recording") return;
    setError("");
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setError("Voiceover recording is not supported in this browser.");
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = getAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];
      timelineStartRef.current = Math.max(0, start);
      startedAtRef.current = performance.now();
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => setError("The browser could not record this voiceover. Check microphone permissions and try again.");
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        const duration = Math.max(0, (performance.now() - startedAtRef.current) / 1000);
        chunksRef.current = [];
        stream?.getTracks().forEach((audioTrack) => audioTrack.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setIsRecording(false);
        if (!blob.size || duration < 0.15) {
          setError("The voiceover was too short to save. Record a little longer and try again.");
          return;
        }
        replaceTrack({
          id: createId(),
          blob,
          previewUrl: URL.createObjectURL(blob),
          name: "Recorded voiceover",
          sourceDuration: duration,
          volume: 1,
          muted: false,
          clips: [{ id: createId(), start: timelineStartRef.current, offset: 0, duration }],
        });
      };
      recorder.start(250);
      setIsRecording(true);
    } catch (caught) {
      stream?.getTracks().forEach((audioTrack) => audioTrack.stop());
      streamRef.current = null;
      recorderRef.current = null;
      setIsRecording(false);
      setError(caught instanceof Error
        ? caught.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow microphone access to record a voiceover."
          : `Could not start voiceover recording: ${caught.message}`
        : "Could not start voiceover recording.");
    }
  }, [replaceTrack]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder?.state === "recording") recorder.stop();
  }, []);

  const uploadAudio = useCallback(async (file: File, start: number, durationHint?: number): Promise<boolean> => {
    setError("");
    if (!file.type.startsWith("audio/")) {
      setError("Choose a supported audio file for your voiceover.");
      return false;
    }

    const previewUrl = URL.createObjectURL(file);
    try {
      const audio = new Audio();
      audio.preload = "metadata";
      await new Promise<void>((resolve, reject) => {
        audio.onloadedmetadata = () => resolve();
        audio.onerror = () => reject(new Error("This audio file could not be opened."));
        audio.src = previewUrl;
      });
      // Browser-recorded WebM/Opus reports Infinity until scanned to the end.
      const duration = durationHint !== undefined && Number.isFinite(durationHint) && durationHint > 0
        ? durationHint
        : await resolveMediaDuration(audio);
      audio.removeAttribute("src");
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("This audio file has no playable duration.");
      replaceTrack({
        id: createId(),
        blob: file,
        previewUrl,
        name: file.name,
        sourceDuration: duration,
        volume: 1,
        muted: false,
        clips: [{ id: createId(), start: Math.max(0, start), offset: 0, duration }],
      });
      return true;
    } catch (caught) {
      URL.revokeObjectURL(previewUrl);
      setError(caught instanceof Error ? caught.message : "Could not load this voiceover file.");
      return false;
    }
  }, [replaceTrack]);

  const deleteTrack = useCallback(() => {
    if (trackRef.current) URL.revokeObjectURL(trackRef.current.previewUrl);
    trackRef.current = null;
    setTrack(null);
  }, []);

  const loadTrack = useCallback((storedTrack: PersistedVoiceoverTrack | null) => {
    if (!storedTrack) {
      deleteTrack();
      return;
    }
    replaceTrack({ ...storedTrack, previewUrl: URL.createObjectURL(storedTrack.blob) });
  }, [deleteTrack, replaceTrack]);

  /** Replaces the clip layout (move, trim, split, delete). The audio stays loaded so edits can be undone. */
  const setClips = useCallback((clips: VoiceoverClip[]) => {
    const current = trackRef.current;
    if (!current) return;
    const updated = { ...current, clips: [...clips].sort((first, second) => first.start - second.start) };
    trackRef.current = updated;
    setTrack(updated);
  }, []);

  const setVolume = useCallback((volume: number) => {
    const current = trackRef.current;
    if (!current || !Number.isFinite(volume)) return;
    const updated = { ...current, volume: Math.min(1, Math.max(0, volume)) };
    trackRef.current = updated;
    setTrack(updated);
  }, []);

  const setMuted = useCallback((muted: boolean) => {
    const current = trackRef.current;
    if (!current) return;
    const updated = { ...current, muted };
    trackRef.current = updated;
    setTrack(updated);
  }, []);

  useEffect(() => () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((audioTrack) => audioTrack.stop());
    if (trackRef.current) URL.revokeObjectURL(trackRef.current.previewUrl);
  }, []);

  return { track, isRecording, error, setError, startRecording, stopRecording, uploadAudio, deleteTrack, loadTrack, setClips, setVolume, setMuted };
}
