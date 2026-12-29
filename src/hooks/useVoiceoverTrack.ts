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
  const [error, setError] = useState("");
  const trackRef = useRef<VoiceoverTrack | null>(null);

  const replaceTrack = useCallback((next: VoiceoverTrack) => {
    if (trackRef.current) URL.revokeObjectURL(trackRef.current.previewUrl);
    const updated = { ...next, muted: next.muted ?? false };
    trackRef.current = updated;
    setTrack(updated);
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
    if (trackRef.current) URL.revokeObjectURL(trackRef.current.previewUrl);
  }, []);

  return { track, error, setError, uploadAudio, deleteTrack, loadTrack, setClips, setVolume, setMuted };
}
