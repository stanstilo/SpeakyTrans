import { useState } from "react";
import { Clapperboard, Download, Film, Share2, Trash2 } from "lucide-react";
import type { RecordedVideo } from "../types";

type Props = {
  recordings: RecordedVideo[];
  isRecordingsLoading: boolean;
  recordingsLoadError: string;
  recordingsSaveError: string;
  onRetryLoadRecordings: () => void;
  isCaptureBusy: boolean;
  onOpenInStudio: (recordingId: string) => void;
  onExport: (recording: RecordedVideo) => void;
  isExporting: boolean;
  onShare: (recording: RecordedVideo) => void;
  sharingRecordingId: string | null;
  onDelete: (recordingId: string) => void;
  onCreateRecording: () => void;
};

function getRecordingFormat(recording: RecordedVideo) {
  return recording.blob.type.toLowerCase().includes("mp4") ? "MP4" : "WebM";
}

function getRecordingDate(recording: RecordedVideo) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(recording.createdAt));
}

type RecordingCardProps = {
  recording: RecordedVideo;
  index: number;
  total: number;
  isCaptureBusy: boolean;
  onOpenInStudio: (recordingId: string) => void;
  onExport: (recording: RecordedVideo) => void;
  isExporting: boolean;
  onShare: (recording: RecordedVideo) => void;
  sharingRecordingId: string | null;
  onDelete: (recordingId: string) => void;
};

function RecordingCard({
  recording,
  index,
  total,
  isCaptureBusy,
  onOpenInStudio,
  onExport,
  isExporting,
  onShare,
  sharingRecordingId,
  onDelete,
}: RecordingCardProps) {
  const [previewError, setPreviewError] = useState(false);
  const date = getRecordingDate(recording);
  const format = getRecordingFormat(recording);

  return (
    <article className="recording-card">
      <div className="recording-card-preview">
        <video
          src={recording.previewUrl}
          controls
          playsInline
          preload="metadata"
          aria-label={`Preview recording ${index + 1}`}
          onError={(event) => {
            if (event.currentTarget.currentSrc === recording.previewUrl) setPreviewError(true);
          }}
        />
        {previewError && <span className="recording-preview-error" role="status">Preview unavailable in this browser</span>}
        <span className="recording-format-badge">{format}</span>
      </div>
      <div className="recording-card-info">
        <h2>Recording {total - index}</h2>
        <p>{date} <span aria-hidden="true">·</span> {format}</p>
      </div>
      <div className="recording-card-actions">
        <button type="button" className="library-open-button" onClick={() => onOpenInStudio(recording.id)}>
          <Clapperboard size={14} /> Open in studio
        </button>
        <button type="button" className="library-icon-button" onClick={() => onShare(recording)} disabled={sharingRecordingId !== null || isExporting} aria-label={`Share recording ${total - index}`} aria-busy={sharingRecordingId === recording.id} title={sharingRecordingId === recording.id ? "Uploading video" : "Create a public share link"}>
          <Share2 size={15} />
        </button>
        <button type="button" className="library-icon-button" onClick={() => onExport(recording)} disabled={isExporting} aria-label={`Export recording ${total - index} with latest edits`} title="Export with latest edits">
          <Download size={15} />
        </button>
        <button type="button" className="library-icon-button library-delete-button" disabled={isCaptureBusy} onClick={() => onDelete(recording.id)} aria-label={`Delete recording ${index + 1}`} title="Delete recording">
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  );
}

export function VideoLibrary({
  recordings,
  isRecordingsLoading,
  recordingsLoadError,
  recordingsSaveError,
  onRetryLoadRecordings,
  isCaptureBusy,
  onOpenInStudio,
  onExport,
  isExporting,
  onShare,
  sharingRecordingId,
  onDelete,
  onCreateRecording,
}: Props) {
  return (
    <section className="video-library" aria-labelledby="video-library-title">
      <header className="video-library-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><Film size={12} /></span> YOUR CREATIONS</div>
          <h1 id="video-library-title" tabIndex={-1}>Your recordings</h1>
          <p>Previews show the original recording. Exports and shared links include your latest edits.</p>
        </div>
        <div className="video-library-summary" aria-live="polite">
          <span>{recordings.length}</span> {recordings.length === 1 ? "video" : "videos"} saved locally
        </div>
      </header>

      {recordingsSaveError && <p className="recording-storage-warning" role="alert">{recordingsSaveError}</p>}
      {recordingsLoadError && (
        <div className="recording-storage-error" role="alert">
          <p>{recordingsLoadError}</p>
          <button type="button" className="library-primary-button" onClick={onRetryLoadRecordings} disabled={isRecordingsLoading}>
            {isRecordingsLoading ? "Loading…" : "Try again"}
          </button>
        </div>
      )}
      {isRecordingsLoading && recordings.length === 0 && !recordingsLoadError && (
        <div className="route-empty-state recordings-loading-note" role="status">Loading saved videos…</div>
      )}
      {recordings.length === 0 && !isRecordingsLoading && !recordingsLoadError ? (
        <div className="video-library-empty">
          <span className="video-library-empty-icon"><Film size={21} /></span>
          <h2>No recordings yet</h2>
          <p>Videos you record will appear here. You can come back to Studio whenever you’re ready.</p>
          <button type="button" className="library-primary-button" onClick={onCreateRecording}>
            <Clapperboard size={15} /> Open studio
          </button>
        </div>
      ) : recordings.length > 0 ? (
        <div className="recording-grid" aria-label="Recorded videos">
          {recordings.map((recording, index) => {
            return (
              <RecordingCard
                key={recording.id}
                recording={recording}
                index={index}
                total={recordings.length}
                isCaptureBusy={isCaptureBusy}
                onOpenInStudio={onOpenInStudio}
                onExport={onExport}
                isExporting={isExporting}
                onShare={onShare}
                sharingRecordingId={sharingRecordingId}
                onDelete={onDelete}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
