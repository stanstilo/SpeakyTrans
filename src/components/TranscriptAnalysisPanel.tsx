import { useEffect, useState } from "react";
import { BookOpen, LoaderCircle, Sparkles } from "lucide-react";
import { analyzeTranscript, type TranscriptAnalysis } from "../lib/transcriptAnalysis";

type Props = {
  transcriptText: string;
};

const MAX_TRANSCRIPT_LENGTH = 30_000;

export function TranscriptAnalysisPanel({ transcriptText }: Props) {
  const [transcript, setTranscript] = useState(transcriptText);
  const [manualDraft, setManualDraft] = useState(false);
  const [analysis, setAnalysis] = useState<TranscriptAnalysis | null>(null);
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);

  useEffect(() => {
    if (!manualDraft) setTranscript(transcriptText);
  }, [manualDraft, transcriptText]);

  async function runAnalysis() {
    setAnalyzing(true);
    setError("");
    setAnalysis(null);
    try {
      const result = await analyzeTranscript(transcript.trim());
      if (!Array.isArray(result.keyPoints) || !Array.isArray(result.resources)
        || !Array.isArray(result.beginnerContext) || !Array.isArray(result.nextSteps)) {
        throw new Error("The analysis service returned an invalid result.");
      }
      setAnalysis(result);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not analyze this transcript.");
    } finally {
      setAnalyzing(false);
    }
  }

  const transcriptLength = transcript.trim().length;
  const tooLong = transcriptLength > MAX_TRANSCRIPT_LENGTH;

  return (
    <section className="transcript-analysis-panel" aria-labelledby="transcript-analysis-heading">
      <div className="section-heading">
        <span className="section-icon coral"><Sparkles size={15} /></span>
        <div><h3 id="transcript-analysis-heading">Transcript learning guide</h3><p>Turn video speech into a beginner-friendly study outline.</p></div>
      </div>
      <label className="field-label" htmlFor="transcript-analysis-text">Transcript text</label>
      <textarea
        id="transcript-analysis-text"
        className="transcript-analysis-input"
        value={transcript}
        maxLength={MAX_TRANSCRIPT_LENGTH + 1}
        placeholder="Generate captions from a video, or paste transcripts from one or more videos here."
        disabled={analyzing}
        onChange={(event) => {
          setTranscript(event.target.value);
          setManualDraft(true);
          setAnalysis(null);
          setError("");
        }}
      />
      <div className="transcript-analysis-meta">
        <span>{transcriptLength.toLocaleString()} / {MAX_TRANSCRIPT_LENGTH.toLocaleString()} characters</span>
        {transcriptText && <button type="button" onClick={() => {
          setTranscript(transcriptText);
          setManualDraft(false);
          setAnalysis(null);
          setError("");
        }} disabled={analyzing}>Use current captions</button>}
      </div>
      {tooLong && <p className="inline-error" role="alert">Shorten the transcript to 30,000 characters before analyzing.</p>}
      <button type="button" className="voice-track-button transcript-analysis-submit" onClick={() => void runAnalysis()} disabled={analyzing || !transcript.trim() || tooLong}>
        {analyzing ? <LoaderCircle size={13} className="ai-voice-spinner" /> : <Sparkles size={13} />}
        {analyzing ? "Analyzing transcript…" : "Analyze transcript"}
      </button>
      <p className="transcript-analysis-privacy">The transcript is sent to Google Gemini or Cloudflare Workers AI for analysis, and Google may use it to improve its products. Leave out personal or confidential details. Learning links open site-scoped searches and are not live-verified.</p>
      {error && <p className="inline-error" role="alert">{error}</p>}

      {analysis && (
        <div className="transcript-analysis-results" aria-live="polite">
          <section>
            <h4>Key Points &amp; Takeaways</h4>
            <ul>{analysis.keyPoints.map((point, index) => <li key={`point-${index}`}>{point}</li>)}</ul>
          </section>
          <section>
            <h4>Learning Resources</h4>
            <ul className="transcript-resource-list">
              {analysis.resources.map((resource, index) => (
                <li key={`${resource.website}-${index}`}>
                  <a href={resource.url} target="_blank" rel="noreferrer"><BookOpen size={12} /> {resource.topic} · {resource.website}</a>
                  {resource.reason && <small>{resource.reason}</small>}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h4>Important Context for Beginners</h4>
            <ul>{analysis.beginnerContext.map((item, index) => <li key={`context-${index}`}>{item}</li>)}</ul>
          </section>
          <section>
            <h4>Suggested Next Steps</h4>
            <ul>{analysis.nextSteps.map((item, index) => <li key={`step-${index}`}>{item}</li>)}</ul>
          </section>
        </div>
      )}
    </section>
  );
}
