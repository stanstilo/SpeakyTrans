import { useState } from "react";
import { Clapperboard, Download, Film, Play, RotateCcw, Share2, Trash2 } from "lucide-react";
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
  /** The picture of a recording's edited version, once there is one. Null if the recording has no edits. */
  getEditedPreview: (recording: RecordedVideo) => EditedPreviewPicture | null;
  onPlayEdited: (recordingId: string) => void;
  onRevert: (recordingId: string) => void;
  onCreateRecording: () => void;
};

type EditedPreviewPicture = { posterUrl?: string };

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
  editedPreview: EditedPreviewPicture | null;
  onPlayEdited: (recordingId: string) => void;
  onRevert: (recordingId: string) => void;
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
  editedPreview,
  onPlayEdited,
  onRevert,
}: RecordingCardProps) {
  const [previewError, setPreviewError] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const showEdited = editedPreview !== null && !showOriginal;
  const number = total - index;
  const date = getRecordingDate(recording);
  const format = getRecordingFormat(recording);

  return (
    <article className="recording-card">
      <div className="recording-card-preview">
        {showEdited ? (
          <button
            type="button"
            id={`play-edited-${recording.id}`}
            className="recording-play-button"
            disabled={isCaptureBusy}
            aria-label={`Play edited version of recording ${number}`}
            onClick={() => onPlayEdited(recording.id)}
          >
            {editedPreview.posterUrl && <img src={editedPreview.posterUrl} alt="" />}
            <span className="recording-play-icon"><Play size={18} fill="currentColor" /></span>
          </button>
        ) : (
          <video
            src={recording.previewUrl}
            controls
            playsInline
            preload="metadata"
            aria-label={`Preview recording ${number}`}
            onError={(event) => {
              if (event.currentTarget.currentSrc === recording.previewUrl) setPreviewError(true);
            }}
          />
        )}
        {editedPreview && <span className="recording-edited-badge">{showEdited ? "Edited" : "Original"}</span>}
        {!showEdited && previewError && <span className="recording-preview-error" role="status">Preview unavailable in this browser</span>}
        <span className="recording-format-badge">{format}</span>
      </div>
      <div className="recording-card-info">
        <h2>Recording {number}</h2>
        <p>{date} <span aria-hidden="true">·</span> {format}</p>
        {editedPreview && (
          <div className="recording-version-actions">
            <button type="button" onClick={() => setShowOriginal(!showOriginal)} aria-label={`${showOriginal ? "View edited version" : "View original"} of recording ${number}`}>
              {showOriginal ? "View edited" : "View original"}
            </button>
            <button type="button" onClick={() => onRevert(recording.id)} disabled={isCaptureBusy || isExporting || sharingRecordingId !== null} aria-label={`Revert recording ${number} to original`}>
              <RotateCcw size={10} /> Revert to original
            </button>
          </div>
        )}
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
  getEditedPreview,
  onPlayEdited,
  onRevert,
  onCreateRecording,
}: Props) {
  return (
    <section className="video-library" aria-labelledby="video-library-title">
      <header className="video-library-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><Film size={12} /></span> YOUR CREATIONS</div>
          <h1 id="video-library-title" tabIndex={-1}>Your recordings</h1>
          <p>Previews, exports and shared links show your latest edits. Your original recordings are always kept.</p>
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
                editedPreview={getEditedPreview(recording)}
                onPlayEdited={onPlayEdited}
                onRevert={onRevert}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
