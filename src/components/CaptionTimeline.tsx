import { Pause, Play, Plus, Scissors, Trash2, Volume2, X } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent } from "react";
import type { Caption, VoiceoverTrack } from "../types";

type Props = {
  captions: Caption[];
  currentTime: number;
  durationSeconds: number;
  isCaptureActive: boolean;
  canPlayback: boolean;
  isPlaying: boolean;
  hasVideo: boolean;
  trimStart: number;
  trimEnd: number;
  voiceoverTrack: VoiceoverTrack | null;
  onAddCaption: () => void;
  onSeek: (seconds: number) => void;
  onTogglePlayback: () => void;
  onTrimChange: (start: number, end: number) => void;
  onVoiceoverTimingChange: (start: number) => void;
  onCaptionChange: (id: number, text: string) => void;
  onCaptionTimingChange: (id: number, start: number, end: number) => void;
  onSplitCaption: (id: number, at: number) => void;
  onDeleteCaption: (id: number) => void;
};

function stamp(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${String(minutes).padStart(2, "0")}:${String(remaining).padStart(2, "0")}`;
}

export function CaptionTimeline({
  captions,
  currentTime,
  durationSeconds,
  isCaptureActive,
  canPlayback,
  isPlaying,
  hasVideo,
  trimStart,
  trimEnd,
  voiceoverTrack,
  onAddCaption,
  onSeek,
  onTogglePlayback,
  onTrimChange,
  onVoiceoverTimingChange,
  onCaptionChange,
  onCaptionTimingChange,
  onSplitCaption,
  onDeleteCaption,
}: Props) {
  const laneRef = useRef<HTMLDivElement>(null);
  const voiceLaneRef = useRef<HTMLDivElement>(null);
  const pointerId = useRef<number | null>(null);
  const clipDragRef = useRef<{ pointerId: number; id: number; startX: number; start: number; end: number; mode: "move" | "start" | "end" } | null>(null);
  const voiceDragRef = useRef<{ pointerId: number; startX: number; start: number } | null>(null);
  const [selectedCaptionId, setSelectedCaptionId] = useState<number | null>(null);
  const [startDraft, setStartDraft] = useState("");
  const [endDraft, setEndDraft] = useState("");
  const maxCaptionEnd = captions.reduce((latest, item) => Math.max(latest, item.end), 0);
  const voiceoverEnd = voiceoverTrack ? voiceoverTrack.start + voiceoverTrack.duration : 0;
  const timelineDuration = Math.max(10, Math.ceil(Math.max(durationSeconds, maxCaptionEnd, voiceoverEnd, currentTime) / 10) * 10);
  const rulerTicks = Array.from({ length: 7 }, (_, index) => (timelineDuration / 6) * index);
  const orderedCaptions = [...captions].sort((first, second) => first.start - second.start);
  const selectedCaption = orderedCaptions.find((item) => item.id === selectedCaptionId) ?? null;
  const playheadPosition = Math.min(99.5, Math.max(0, (currentTime / timelineDuration) * 100));

  useEffect(() => {
    setStartDraft(selectedCaption ? selectedCaption.start.toFixed(1) : "");
    setEndDraft(selectedCaption ? selectedCaption.end.toFixed(1) : "");
  }, [selectedCaption?.id, selectedCaption?.start, selectedCaption?.end]);

  function seekFromPointer(clientX: number) {
    const lane = laneRef.current;
    if (!lane || isCaptureActive) return;
    const bounds = lane.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (clientX - bounds.left) / bounds.width));
    onSeek(fraction * timelineDuration);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (isCaptureActive || event.button !== 0 || (event.target as HTMLElement).closest(".caption-clip, .voiceover-clip")) return;
    pointerId.current = event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
    seekFromPointer(event.clientX);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const voiceDrag = voiceDragRef.current;
    if (voiceDrag?.pointerId === event.pointerId) {
      const lane = voiceLaneRef.current;
      if (!lane) return;
      const delta = ((event.clientX - voiceDrag.startX) / lane.getBoundingClientRect().width) * timelineDuration;
      onVoiceoverTimingChange(Math.max(0, voiceDrag.start + delta));
      return;
    }
    const drag = clipDragRef.current;
    if (drag?.pointerId === event.pointerId) {
      const lane = laneRef.current;
      const item = captions.find((caption) => caption.id === drag.id);
      if (!lane || !item) return;
      const delta = ((event.clientX - drag.startX) / lane.getBoundingClientRect().width) * timelineDuration;
      if (drag.mode === "move") {
        const start = Math.max(0, drag.start + delta);
        const duration = drag.end - drag.start;
        onCaptionTimingChange(item.id, start, start + duration);
      } else if (drag.mode === "start") {
        onCaptionTimingChange(item.id, Math.max(0, Math.min(drag.end - 0.25, drag.start + delta)), drag.end);
      } else {
        onCaptionTimingChange(item.id, drag.start, Math.max(drag.start + 0.25, drag.end + delta));
      }
      return;
    }
    if (pointerId.current === event.pointerId) seekFromPointer(event.clientX);
  }

  function handlePointerEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (voiceDragRef.current?.pointerId === event.pointerId) {
      voiceDragRef.current = null;
      return;
    }
    if (clipDragRef.current?.pointerId === event.pointerId) {
      clipDragRef.current = null;
      return;
    }
    if (pointerId.current !== event.pointerId) return;
    pointerId.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  }

  function handlePlayheadKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (isCaptureActive) return;
    let nextTime = currentTime;
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") nextTime -= 0.5;
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") nextTime += 0.5;
    else if (event.key === "Home") nextTime = 0;
    else if (event.key === "End") nextTime = timelineDuration;
    else return;
    event.preventDefault();
    onSeek(Math.max(0, Math.min(timelineDuration, nextTime)));
  }

  return (
    <section className="timeline-section" aria-label="Caption timeline">
      <div className="timeline-header">
        <div className="timeline-title"><span>Timeline</span><span className="timeline-divider" /><span className="timeline-subtitle">Captions</span></div>
        <div className="timeline-actions">
          <span className="timeline-clock"><span className="clock-dot" />{stamp(currentTime)}</span>
          <button
            className="timeline-playback-control"
            type="button"
            onClick={onTogglePlayback}
            disabled={!canPlayback}
            aria-label={isPlaying ? "Pause preview" : "Play preview"}
            title={!canPlayback ? "Upload or select a video to play" : isPlaying ? "Pause preview" : "Play preview"}
          >
            {isPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
          </button>
          <span className="timeline-track-type" aria-label="Caption track"><Volume2 size={14} /></span>
          <button className="timeline-tool add-clip" onClick={onAddCaption} type="button"><Plus size={14} /><span>Add line</span></button>
        </div>
      </div>
      <div className="timeline-ruler" aria-hidden="true">
        {rulerTicks.map((time) => <span key={time}>{stamp(time)}</span>)}
      </div>
      <div className="video-trim-controls" aria-label="Video trim range">
        <strong>Trim video</strong>
        <label>In
          <input
            type="number"
            min="0"
            max={hasVideo ? durationSeconds : undefined}
            step="0.1"
            value={trimStart.toFixed(1)}
            disabled={!hasVideo || isCaptureActive}
            onChange={(event) => {
              const start = Number(event.target.value);
              if (Number.isFinite(start)) onTrimChange(Math.max(0, Math.min(trimEnd - 0.1, start)), trimEnd);
            }}
          />
          <span>s</span>
        </label>
        <label>Out
          <input
            type="number"
            min={Math.min(durationSeconds, trimStart + 0.1)}
            max={durationSeconds}
            step="0.1"
            value={trimEnd.toFixed(1)}
            disabled={!hasVideo || isCaptureActive}
            onChange={(event) => {
              const end = Number(event.target.value);
              if (Number.isFinite(end)) onTrimChange(trimStart, Math.max(trimStart + 0.1, Math.min(durationSeconds, end)));
            }}
          />
          <span>s</span>
        </label>
        <span className="trim-duration">{hasVideo ? `${Math.max(0, trimEnd - trimStart).toFixed(1)} sec selected` : "Load a video to set its trim"}</span>
      </div>
      <div className="timeline-track" role="group" aria-label={`${captions.length} caption clips across ${stamp(timelineDuration)}`}>
        <span className="track-label" aria-label="Caption track">CC</span>
        <div
          ref={laneRef}
          className={`track-lane${isCaptureActive ? " live" : ""}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
          onLostPointerCapture={handlePointerEnd}
        >
          {hasVideo && <div className="trim-range" style={{ left: `${(trimStart / timelineDuration) * 100}%`, width: `${Math.max(0, ((trimEnd - trimStart) / timelineDuration) * 100)}%` }} />}
          <div
            className="playhead"
            role="slider"
            tabIndex={isCaptureActive ? -1 : 0}
            aria-label="Timeline playhead"
            aria-disabled={isCaptureActive}
            aria-valuemin={0}
            aria-valuemax={timelineDuration}
            aria-valuenow={Math.round(currentTime * 10) / 10}
            aria-valuetext={`${stamp(currentTime)} of ${stamp(timelineDuration)}`}
            onKeyDown={handlePlayheadKeyDown}
            style={{ left: `${playheadPosition}%` }}
          />
          {captions.length === 0 ? (
            <div className="empty-track">Drag the playhead or click to choose a time <span>+ Add a line above</span></div>
          ) : orderedCaptions.map((item) => {
            const left = Math.min(99.5, Math.max(0, (item.start / timelineDuration) * 100));
            const width = Math.max(0, ((item.end - item.start) / timelineDuration) * 100);
                const beginClipDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
                  if (isCaptureActive || event.button !== 0) return;
                  event.stopPropagation();
                  const edge = (event.target as HTMLElement).closest<HTMLElement>("[data-edge]")?.dataset.edge;
                  clipDragRef.current = {
                    pointerId: event.pointerId,
                    id: item.id,
                    startX: event.clientX,
                    start: item.start,
                    end: item.end,
                    mode: edge === "start" || edge === "end" ? edge : "move",
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                };
            return (
              <button
                className="caption-clip"
                key={item.id}
                type="button"
                aria-pressed={selectedCaptionId === item.id}
                style={{ left: `${left}%`, width: `${width}%` }}
                    onPointerDown={beginClipDrag}
                onClick={() => {
                  setSelectedCaptionId(item.id);
                  if (!isCaptureActive) onSeek(item.start);
                }}
                title={`${stamp(item.start)}-${stamp(item.end)} · ${item.text}`}
                aria-label={`Caption from ${stamp(item.start)} to ${stamp(item.end)}: ${item.text}`}
              >
                <i className="caption-trim-handle left" data-edge="start" aria-hidden="true" />
                <span>{stamp(item.start)}</span><strong>{item.text}</strong>
                <i className="caption-trim-handle right" data-edge="end" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
      {voiceoverTrack && (
          <div className="timeline-track voiceover-timeline-track" role="group" aria-label="Voiceover audio track">
            <span className="track-label" aria-label="Voiceover track"><Volume2 size={14} /></span>
            <div
              ref={voiceLaneRef}
              className="track-lane voiceover-lane"
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              onLostPointerCapture={handlePointerEnd}
            >
              <div className="playhead voiceover-playhead" style={{ left: `${playheadPosition}%` }} />
              <button
                type="button"
                className="voiceover-clip"
                style={{ left: `${Math.min(99, (voiceoverTrack.start / timelineDuration) * 100)}%`, width: `${Math.min(100, (voiceoverTrack.duration / timelineDuration) * 100)}%` }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  voiceDragRef.current = { pointerId: event.pointerId, startX: event.clientX, start: voiceoverTrack.start };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                aria-label={`Voiceover ${voiceoverTrack.name}, starts at ${stamp(voiceoverTrack.start)}, duration ${voiceoverTrack.duration.toFixed(1)} seconds. Drag to reposition.`}
                title={`${voiceoverTrack.name} · drag to reposition`}
              >
                <span className="voiceover-waveform" aria-hidden="true">{Array.from({ length: 34 }, (_, index) => <i key={index} />)}</span>
                <strong>{voiceoverTrack.name}</strong>
              </button>
            </div>
          </div>
      )}
      {selectedCaption && (
        <div className="timeline-caption-editor">
          <div className="timeline-caption-editor-heading">
            <label htmlFor="timeline-caption-text">Edit caption</label>
            <div>
              <button type="button" onClick={() => onSplitCaption(selectedCaption.id, currentTime)} disabled={currentTime <= selectedCaption.start || currentTime >= selectedCaption.end} aria-label="Split caption at playhead" title="Split at playhead"><Scissors size={13} /></button>
              <button type="button" onClick={() => { onDeleteCaption(selectedCaption.id); setSelectedCaptionId(null); }} aria-label="Delete selected caption" title="Delete caption"><Trash2 size={13} /></button>
              <button type="button" onClick={() => setSelectedCaptionId(null)} aria-label="Close caption editor"><X size={13} /></button>
            </div>
          </div>
          <textarea
            id="timeline-caption-text"
            rows={2}
            value={selectedCaption.text}
            onChange={(event) => onCaptionChange(selectedCaption.id, event.target.value)}
          />
          <div className="timeline-time-fields">
            <label>
              Start (seconds)
              <input
                type="number"
                min="0"
                step="0.1"
                value={startDraft}
                onChange={(event) => setStartDraft(event.target.value)}
                onBlur={() => {
                  if (!startDraft.trim()) {
                    setStartDraft(selectedCaption.start.toFixed(1));
                    return;
                  }
                  const start = Number(startDraft);
                  if (Number.isFinite(start)) {
                    onCaptionTimingChange(selectedCaption.id, Math.max(0, start), Math.max(selectedCaption.end, start + 0.25));
                  } else setStartDraft(selectedCaption.start.toFixed(1));
                }}
              />
            </label>
            <label>
              End (seconds)
              <input
                type="number"
                min={(selectedCaption.start + 0.25).toFixed(1)}
                step="0.1"
                value={endDraft}
                onChange={(event) => setEndDraft(event.target.value)}
                onBlur={() => {
                  if (!endDraft.trim()) {
                    setEndDraft(selectedCaption.end.toFixed(1));
                    return;
                  }
                  const end = Number(endDraft);
                  if (Number.isFinite(end)) {
                    onCaptionTimingChange(selectedCaption.id, selectedCaption.start, Math.max(selectedCaption.start + 0.25, end));
                  } else setEndDraft(selectedCaption.end.toFixed(1));
                }}
              />
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
