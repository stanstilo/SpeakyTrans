import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Pause, Play, X } from "lucide-react";
import { createDefaultCaptionCustomization } from "../lib/captionText";
import { fitToFile, getTimelineTime, isArranged, resolveTimelineSeek, setClockSegments } from "../lib/clipLayout";
import { followPlayback, fromOutputTime, playOnAfterFileEnd, syncTrackAudio, toOutputTime } from "../lib/playback";
import { waitForDurationScan } from "../lib/mediaDuration";
import { playMedia } from "../lib/playMedia";
import { detachedWholeVideo } from "../lib/savedEdits";
import { findCaptionAt, findVoiceClipAt, formatTimecode, resolvePlayableTime } from "../lib/timeline";
import { normalizeVideoTransform } from "../lib/videoTransform";
import { DEFAULT_VIDEO_COLOR_GRADE, type RecordedVideo, type RecordedVideoEdits, type VideoSegment } from "../types";
import { VideoCanvas } from "./VideoCanvas";

type Props = {
  recording: RecordedVideo;
  edits: RecordedVideoEdits;
  mediaUrl: string;
  title: string;
  onOpenInStudio: () => void;
  onClose: () => void;
};

const ignore = () => undefined;

/** Plays a recording with its edits applied live, the way Studio previews them, so nothing has to be rendered first. */
export function EditedPlayer({ recording, edits, mediaUrl, title, onOpenInStudio, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const audioRefs = useRef(new Map<string, HTMLAudioElement>());
  const startedRef = useRef(false);
  const [duration, setDuration] = useState(0);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [urls, setUrls] = useState<{ cleaned: string; overlays: Record<string, string>; audio: Record<string, string> } | null>(null);

  const settings = useMemo(() => {
    const hidden = edits.hiddenTracks ?? {};
    const wholeVideoDetached = detachedWholeVideo(edits);
    return {
      transitions: hidden.transitions ? [] : edits.transitions ?? [],
      overlays: hidden.overlays ? [] : edits.overlays ?? [],
      captions: hidden.captions ? [] : edits.captions,
      videoEffects: edits.videoEffects ?? [],
      colorGrade: { ...DEFAULT_VIDEO_COLOR_GRADE, ...edits.colorGrade },
      videoTransform: normalizeVideoTransform(edits.videoTransform),
      captionCustomization: edits.captionCustomization ?? createDefaultCaptionCustomization(),
      masterVolume: edits.masterVolume ?? 1,
      audioMuted: Boolean(edits.clipAudioMuted ?? edits.clipAudioDisabled) && !wholeVideoDetached,
      tracks: [
        ...(edits.voiceover ? [{ ...edits.voiceover, kind: "voice" as const }] : []),
        ...(edits.audioTracks ?? []),
      ].filter((track) => track.clips.length),
      savedSegments: wholeVideoDetached ? edits.segments.map((segment) => ({ ...segment, audioDetached: true })) : edits.segments,
    };
  }, [edits]);
  const { transitions, captions, videoTransform, masterVolume, audioMuted, tracks, savedSegments } = settings;
  const { speed } = videoTransform;

  const segments = useMemo<VideoSegment[]>(() => {
    if (duration <= 0) return savedSegments;
    const fitted = fitToFile(savedSegments, duration);
    return fitted.length ? fitted : [{ id: "full", start: 0, end: duration }];
  }, [duration, savedSegments]);
  const layout = useMemo(() => ({ segments, transitions }), [segments, transitions]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const getLayout = useCallback(() => layoutRef.current, []);

  useEffect(() => {
    const created: string[] = [];
    const urlFor = (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      created.push(url);
      return url;
    };
    setUrls({
      cleaned: edits.cleanedAudioBlob ? urlFor(edits.cleanedAudioBlob) : "",
      overlays: Object.fromEntries(settings.overlays.flatMap(({ id, asset }) => (asset ? [[id, urlFor(asset)]] : []))),
      audio: Object.fromEntries(tracks.map(({ id, blob }) => [id, urlFor(blob)])),
    });
    return () => created.forEach((url) => URL.revokeObjectURL(url));
  }, [edits.cleanedAudioBlob, settings.overlays, tracks]);

  // Removed media elements would keep playing, so stop them when the player closes.
  useLayoutEffect(() => {
    const video = videoRef.current;
    return () => video?.pause();
  }, []);

  // The video plays clips in timeline order, so it needs to know the current layout.
  useLayoutEffect(() => {
    if (videoRef.current) setClockSegments(videoRef.current, segments, speed);
  });

  const seek = useCallback((target: number) => {
    const video = videoRef.current;
    if (!video) return;
    const source = resolveTimelineSeek(video, target);
    if (Math.abs(source - video.currentTime) > 0.001) video.currentTime = source;
    setTime(target);
  }, []);

  const play = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    await waitForDurationScan(video);
    if (videoRef.current !== video) return; // Closed meanwhile.
    const current = layoutRef.current;
    const firstStart = current.segments[0]?.start ?? 0;
    const from = video.ended && !isArranged(current.segments) ? firstStart : getTimelineTime(video);
    seek(resolvePlayableTime(current.segments, from, current.transitions) ?? firstStart);
    try {
      await playMedia(video);
    } catch (caught) {
      // Browsers can refuse to start sound by themselves. The play button still works then.
      if (caught instanceof DOMException && caught.name === "NotAllowedError") return;
      setError(caught instanceof Error ? `Could not play this video: ${caught.message}` : "Could not play this video.");
    }
  }, [seek]);

  const ready = duration > 0 && urls !== null;
  useEffect(() => {
    if (!ready || startedRef.current) return;
    startedRef.current = true;
    void play();
  }, [play, ready]);

  useEffect(() => {
    const video = videoRef.current;
    return playing && video ? followPlayback(video, getLayout, setTime) : undefined;
  }, [getLayout, playing]);

  const arranged = isArranged(segments);
  useEffect(() => {
    const video = videoRef.current;
    return arranged && video ? playOnAfterFileEnd(video, getLayout, setTime) : undefined;
  }, [arranged, getLayout]);

  useEffect(() => {
    const dialogueActive = Boolean(findCaptionAt(edits.captions, time)
      || findVoiceClipAt(edits.voiceover?.clips ?? [], time));
    tracks.forEach((track) => {
      const audio = audioRefs.current.get(track.id);
      if (!audio) return;
      const duck = edits.audioDucking && track.kind === "music" && dialogueActive ? 0.25 : 1;
      audio.volume = track.muted ? 0 : Math.min(1, track.volume * masterVolume * duck);
      audio.playbackRate = speed;
      syncTrackAudio(audio, track.clips, time, playing, (caught) => {
        setError(caught instanceof Error ? `Could not play an audio track: ${caught.message}` : "Could not play an audio track.");
      });
    });
  }, [edits, masterVolume, playing, speed, time, tracks, urls]);

  // Look just inside the end so the last caption stays on screen when playback finishes.
  const lastEnd = segments[segments.length - 1]?.end ?? duration;
  const caption = findCaptionAt(captions, lastEnd > 0 && time >= lastEnd - 0.001 ? lastEnd - 0.002 : time);
  const translation = caption?.translationLanguage === edits.targetLanguage ? caption.translation?.trim() ?? "" : "";
  const bilingual = edits.translationEnabled && Boolean(edits.bilingualCaptions);

  const outputLength = ready ? toOutputTime(layout, lastEnd) / speed : 0;
  const outputTime = ready ? Math.min(outputLength, toOutputTime(layout, time) / speed) : 0;
  const toggle = () => {
    if (playing) videoRef.current?.pause();
    else void play();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section
        className="edited-player"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edited-player-title"
        onKeyDown={(event) => { if (event.key === "Escape" && !document.fullscreenElement) onClose(); }}
      >
        <header>
          <h2 id="edited-player-title">{title} <span>Edited version</span></h2>
          <button type="button" className="library-icon-button" autoFocus onClick={onClose} aria-label="Close player" title="Close"><X size={15} /></button>
        </header>
        <div className="edited-player-stage" ref={stageRef}>
          <VideoCanvas
            videoRef={videoRef}
            mediaUrl={mediaUrl}
            cleanedAudioUrl={urls?.cleaned ?? ""}
            caption={(edits.translationEnabled && !bilingual ? translation : caption?.text) ?? ""}
            translatedCaption={bilingual ? translation : null}
            captionStart={caption?.start ?? null}
            captionEnd={caption ? Math.min(caption.end, lastEnd) : null}
            currentTime={time}
            translationEnabled={edits.translationEnabled}
            translationPending={false}
            captionStyle={edits.captionStyle}
            captionCustomization={settings.captionCustomization}
            captionId={caption?.id ?? null}
            videoFilter={edits.videoFilter}
            colorGrade={settings.colorGrade}
            videoEffects={settings.videoEffects}
            videoTransform={videoTransform}
            segments={segments}
            transitions={transitions}
            overlays={settings.overlays}
            overlayAssetUrls={urls?.overlays ?? {}}
            selectedOverlayId={null}
            onOverlayPositionChange={ignore}
            onOverlayEditStart={ignore}
            onOverlaySelect={ignore}
            onOverlayEdit={ignore}
            onOverlayDelete={ignore}
            onOverlayUpdate={ignore}
            overlayVolume={masterVolume}
            volume={audioMuted ? 0 : edits.originalVolume * masterVolume}
            videoDisabled={Boolean(edits.videoDisabled)}
            audioMuted={audioMuted}
            orientation={recording.orientation ?? "portrait"}
            recordingSource={recording.recordingSource ?? "camera"}
            isCapturing={false}
            isRecording={false}
            isScreenCameraRecording={false}
            cameraPreviewStream={null}
            cameraCorner="bottom-right"
            cameraPosition={null}
            onCameraPositionChange={ignore}
            showCaptionOverlay
            onTimeChange={setTime}
            onDurationChange={setDuration}
            onPlaybackChange={setPlaying}
            onTogglePlayback={toggle}
            onUpload={ignore}
            onOpenEffects={ignore}
            onError={setError}
            onUnsupportedMedia={() => false}
          />
        </div>
        {tracks.map(({ id }) => (
          <audio
            key={id}
            ref={(element) => {
              if (element) audioRefs.current.set(id, element);
              else {
                audioRefs.current.get(id)?.pause();
                audioRefs.current.delete(id);
              }
            }}
            className="visually-hidden"
            src={urls?.audio[id]}
            preload="auto"
            aria-hidden="true"
          />
        ))}
        {error && <p className="edited-player-error" role="alert">{error} <button type="button" onClick={onOpenInStudio}>Open in studio</button></p>}
        <div className="edited-player-controls">
          <button type="button" className="library-icon-button" onClick={toggle} disabled={!ready} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
          </button>
          <input
            type="range"
            min={0}
            max={outputLength || 1}
            step={0.01}
            value={outputTime}
            disabled={!ready}
            onChange={(event) => seek(fromOutputTime(layout, Number(event.target.value) * speed))}
            aria-label="Position in the video"
            aria-valuetext={`${formatTimecode(outputTime, 0)} of ${formatTimecode(outputLength, 0)}`}
          />
          <span className="edited-player-time">{ready ? `${formatTimecode(outputTime, 0)} / ${formatTimecode(outputLength, 0)}` : "Loading…"}</span>
          <button
            type="button"
            className="library-icon-button"
            onClick={() => void stageRef.current?.querySelector(".video-frame")?.requestFullscreen?.().catch(() => setError("Fullscreen is not available in this browser."))}
            aria-label="Fullscreen"
            title="Fullscreen"
          ><Maximize2 size={14} /></button>
        </div>
      </section>
    </div>
  );
}
