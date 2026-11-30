import { ArrowDownToLine, FileText, Film, Share2, Subtitles, Video } from "lucide-react";
import type { RecordedVideo } from "../types";

type Props = {
  recordings: RecordedVideo[];
  captionCount: number;
  onExportVideo: (recording: RecordedVideo) => void;
  onShareVideo: (recording: RecordedVideo) => void;
  sharingRecordingId: string | null;
  onExportTranscript: () => void;
  onExportSubtitles: () => void;
};

function getFormat(recording: RecordedVideo) {
  return recording.blob.type.toLowerCase().includes("mp4") ? "MP4" : "WebM";
}

export function ExportPage({
  recordings,
  captionCount,
  onExportVideo,
  onShareVideo,
  sharingRecordingId,
  onExportTranscript,
  onExportSubtitles,
}: Props) {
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
            <h2 id="export-videos-title">Recorded videos</h2>
            <p>Videos stay here until you choose to export or delete them.</p>
          </div>
          <span className="route-section-count">{recordings.length}</span>
        </div>
        {recordings.length === 0 ? (
          <div className="route-empty-state">
            <Film size={20} />
            <p>No recorded videos to export yet.</p>
          </div>
        ) : (
          <div className="export-video-list">
            {recordings.map((recording, index) => {
              const format = getFormat(recording);
              const date = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })
                .format(new Date(recording.createdAt));
              return (
                <article className="export-video-row" key={recording.id}>
                  <span className="route-card-icon"><Video size={17} /></span>
                  <div className="export-video-copy">
                    <h3>Recording {recordings.length - index}</h3>
                    <p>{date} · {format} · {Math.max(1, Math.round(recording.blob.size / 1024))} KB</p>
                  </div>
                  <button type="button" className="route-secondary-action" onClick={() => onShareVideo(recording)} disabled={sharingRecordingId !== null} aria-label={`Share recording ${recordings.length - index}`} aria-busy={sharingRecordingId === recording.id}>
                    <Share2 size={14} /> {sharingRecordingId === recording.id ? "Uploading…" : "Share"}
                  </button>
                  <button type="button" className="route-primary-action" onClick={() => onExportVideo(recording)}>
                    <ArrowDownToLine size={14} /> Export {format}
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
