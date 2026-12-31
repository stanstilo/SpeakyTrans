import { ArrowDownToLine, FileText, Film, Share2, Subtitles, Video } from "lucide-react";
import { describeEdits } from "../lib/savedEdits";
import type { RecordedVideo } from "../types";

type Props = {
  recordings: RecordedVideo[];
  captionCount: number;
  /** Downloads the recording with its latest edits. */
  onExportVideo: (recording: RecordedVideo) => void;
  onExportOriginal: (recording: RecordedVideo) => void;
  /** The recording open in Studio, if any. */
  openRecordingId: string | null;
  /** An uploaded video open in Studio. It isn't stored, so it is only listed while it is open. */
  openUpload: { title: string; summary: string; onExport: () => void; onExportOriginal: () => void } | null;
  onOpenStudio: () => void;
  exportFormat: string;
  isExporting: boolean;
  onShareVideo: (recording: RecordedVideo) => void;
  sharingRecordingId: string | null;
  onExportTranscript: () => void;
  onExportSubtitles: () => void;
};

const savedTime = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "medium" });

function getFormat(recording: RecordedVideo) {
  return recording.blob.type.toLowerCase().includes("mp4") ? "MP4" : "WebM";
}

export function ExportPage({
  recordings,
  captionCount,
  onExportVideo,
  onExportOriginal,
  openRecordingId,
  openUpload,
  onOpenStudio,
  exportFormat,
  isExporting,
  onShareVideo,
  sharingRecordingId,
  onExportTranscript,
  onExportSubtitles,
}: Props) {
  const editedFormat = exportFormat.toLowerCase() === "mp4" ? "MP4" : "WebM";
  const videoCount = recordings.length + (openUpload ? 1 : 0);
  return (
    <section className="route-page export-page" aria-labelledby="export-page-title">
      <header className="route-page-header">
        <div>
          <div className="eyebrow page-eyebrow"><span className="eyebrow-mark"><ArrowDownToLine size={12} /></span> YOUR FILES, YOUR CHOICE</div>
          <h1 id="export-page-title">Export your work</h1>
          <p>Download your files or create a public link to share a recording.</p>
          <p className="share-privacy-note">Sharing uploads a copy to public video storage. Anyone with the link can watch it; revoke access from the share panel.</p>
        </div>
      </header>

      <section className="export-format-section" aria-labelledby="export-format-title">
        <div className="route-section-heading">
          <div>
            <h2 id="export-format-title">Text exports</h2>
            <p>{captionCount ? `${captionCount} caption${captionCount === 1 ? "" : "s"} ready` : "Add captions in Studio to enable text exports."}</p>
          </div>
        </div>
        <div className="export-format-grid">
          <article className="export-format-card">
            <span className="route-card-icon"><FileText size={17} /></span>
            <div><h3>Transcript</h3><p>Plain text · TXT</p></div>
            <button type="button" className="route-card-action" onClick={onExportTranscript} disabled={captionCount === 0} aria-label="Download transcript">
              <ArrowDownToLine size={15} />
            </button>
          </article>
          <article className="export-format-card">
            <span className="route-card-icon"><Subtitles size={17} /></span>
            <div><h3>Subtitles</h3><p>Timed captions · SRT</p></div>
            <button type="button" className="route-card-action" onClick={onExportSubtitles} disabled={captionCount === 0} aria-label="Download SRT subtitles">
              <ArrowDownToLine size={15} />
            </button>
          </article>
        </div>
      </section>

      <section className="export-videos-section" aria-labelledby="export-videos-title">
        <div className="route-section-heading">
          <div>
            <h2 id="export-videos-title">Your videos</h2>
            <p>Edits save automatically as you work. Exports and shared links always use the latest ones. Rendering takes about as long as the video.</p>
          </div>
          <span className="route-section-count">{videoCount}</span>
        </div>
        {videoCount === 0 ? (
          <div className="route-empty-state">
            <Film size={20} />
            <p>No videos to export yet.</p>
          </div>
        ) : (
          <div className="export-video-list">
            {openUpload && (
              <article className="export-video-row">
                <span className="route-card-icon"><Video size={17} /></span>
                <div className="export-video-copy">
                  <h3>{openUpload.title} <button type="button" className="export-open-badge" onClick={onOpenStudio}>Open in Studio</button></h3>
                  <p className="export-video-edits">{openUpload.summary}</p>
                  <p>Uploaded video · Export it before you refresh or close this page</p>
                </div>
                <button type="button" className="route-secondary-action" onClick={openUpload.onExportOriginal} aria-label="Download original uploaded video">
                  <ArrowDownToLine size={14} /> Original
                </button>
                <button type="button" className="route-primary-action" onClick={openUpload.onExport} disabled={isExporting} aria-label="Export uploaded video with latest edits">
                  <ArrowDownToLine size={14} /> Export {editedFormat}
                </button>
              </article>
            )}
            {recordings.map((recording, index) => {
              const format = getFormat(recording);
              const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
                .format(new Date(recording.createdAt));
              return (
                <article className="export-video-row" key={recording.id}>
                  <span className="route-card-icon"><Video size={17} /></span>
                  <div className="export-video-copy">
                    <h3>Recording {recordings.length - index}{recording.id === openRecordingId && <> <button type="button" className="export-open-badge" onClick={onOpenStudio}>Open in Studio</button></>}</h3>
                    {recording.edits && <p className="export-video-edits">{describeEdits(recording.edits)}</p>}
                    <p>Recorded {date}{recording.edits?.savedAt ? ` · Edits saved ${savedTime.format(new Date(recording.edits.savedAt))}` : ""}</p>
                  </div>
                  <button type="button" className="route-secondary-action" onClick={() => onShareVideo(recording)} disabled={sharingRecordingId !== null || isExporting} aria-label={`Share recording ${recordings.length - index}`} aria-busy={sharingRecordingId === recording.id}>
                    <Share2 size={14} /> {sharingRecordingId === recording.id ? "Uploading…" : "Share"}
                  </button>
                  <button type="button" className="route-secondary-action" onClick={() => onExportOriginal(recording)} aria-label={`Download original recording ${recordings.length - index}`} title="The recording as it was when you stopped, without later edits">
                    <ArrowDownToLine size={14} /> Original
                  </button>
                  <button type="button" className="route-primary-action" onClick={() => onExportVideo(recording)} disabled={isExporting} aria-label={`Export recording ${recordings.length - index} with latest edits`}>
                    <ArrowDownToLine size={14} /> Export {recording.edits ? editedFormat : format}
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </section>
  );
}
