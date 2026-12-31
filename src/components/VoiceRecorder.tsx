import { useEffect, useRef, useState } from "react";
import { AudioLines, Captions, CircleStop, Download, MapPin, Mic2, RotateCcw, Trash2, Upload } from "lucide-react";
import type { VoiceCapture } from "../hooks/useVoiceCapture";
import { captionsToText } from "../lib/captions";
import { LANGUAGES } from "../lib/languages";
import { formatTimecode } from "../lib/timeline";

export type VoiceUse = "both" | "transcript" | "voiceover";

type Props = {
  capture: VoiceCapture;
  /** True while a video recording, export or similar is using the microphone or timeline. */
  disabled: boolean;
  playhead: number;
  language: string;
  onLanguageChange: (language: string) => void;
  onUse: (use: VoiceUse) => void;
  onDownload: (kind: "voice" | "transcript") => void;
};

/** Recording time and a level bar, so a muted microphone is noticed right away. */
function RecordingMeter({ capture }: { capture: VoiceCapture }) {
  const levelRef = useRef<HTMLSpanElement>(null);
  const [seconds, setSeconds] = useState(0);
  const { streamRef, startedAtRef } = capture;

  useEffect(() => {
    const stream = streamRef.current;
    if (!stream) return;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const timer = window.setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      const loudness = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      if (levelRef.current) levelRef.current.style.transform = `scaleX(${Math.min(1, loudness * 6)})`;
      setSeconds(Math.floor((performance.now() - startedAtRef.current) / 1000));
    }, 80);
    return () => {
      window.clearInterval(timer);
      void context.close();
    };
  }, [startedAtRef, streamRef]);

  return (
    <div className="voice-recorder-meter">
      <strong role="timer">{formatTimecode(seconds, 0)}</strong>
      <span className="voice-recorder-level" aria-hidden="true"><span ref={levelRef} /></span>
    </div>
  );
}

export function VoiceRecorder({ capture, disabled, playhead, language, onLanguageChange, onUse, onDownload }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { status, take, captions, error } = capture;
  const recording = status === "recording";
  const busy = status === "starting" || recording;
  const text = captionsToText(captions);

  return (
    <section className="editor-section video-transcription-section voice-recorder">
      <div className="section-heading"><span className="section-icon coral"><Mic2 size={15} /></span><div><h3>Voice recorder</h3><p>Record your voice or upload an audio file, then use it as a transcript, a voiceover, or both.</p></div></div>

      <label className="field-label" htmlFor="voice-recorder-language">Spoken language</label>
      <div className="select-wrap"><select id="voice-recorder-language" value={language} disabled={busy} onChange={(event) => onLanguageChange(event.target.value)}>{LANGUAGES.map((item) => <option value={item.code} key={item.code}>{item.name}</option>)}</select></div>

      <div className="voice-track-actions">
        <button id="voice-recorder-button" type="button" className={`voice-track-button${recording ? " recording" : ""}`} onClick={recording ? capture.stop : () => void capture.start(playhead)} disabled={status === "starting" || (disabled && !recording)}>
          {recording ? <CircleStop size={13} /> : <Mic2 size={13} />}
          {recording ? "Stop recording" : status === "starting" ? "Starting…" : take ? "Record again" : "Record voice"}
        </button>
        <button type="button" className="voice-track-button secondary" onClick={() => (recording ? capture.discard() : fileRef.current?.click())} disabled={status === "starting"}>
          {recording ? <><Trash2 size={13} /> Discard</> : <><Upload size={13} /> Upload voice</>}
        </button>
        <input ref={fileRef} className="visually-hidden" type="file" accept="audio/*" tabIndex={-1} aria-label="Choose a voice audio file" onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void capture.open(file);
        }} />
      </div>

      {recording && <RecordingMeter capture={capture} />}

      {take && !busy && (
        <div className="voice-recorder-take">
          <audio src={take.url} controls preload="metadata" aria-label="Your voice recording" />
          {status === "transcribing"
            ? <p className="inline-note" role="status"><span className="loading-dot" /> Writing the transcript on this device… The first time takes longer.</p>
            : text && <p className="voice-recorder-text" tabIndex={0} aria-label="Transcript">{text}</p>}
          <button type="button" className="voice-track-button voice-recorder-main" onClick={() => onUse("both")} disabled={disabled || !text}><Captions size={13} /> Add transcript and voice</button>
          <div className="voice-track-actions">
            <button type="button" className="voice-track-button secondary" onClick={() => onUse("transcript")} disabled={disabled || !text}><Captions size={13} /> Transcript only</button>
            <button type="button" className="voice-track-button secondary" onClick={() => onUse("voiceover")} disabled={disabled}><AudioLines size={13} /> Voiceover only</button>
          </div>
          <p className="video-transcription-note">{take.start === null ? `Added at the playhead, ${formatTimecode(playhead, 1)}.` : `Added at ${formatTimecode(take.start, 1)}, where you started recording.`} You can edit the words after adding them.</p>
          <div className="voice-recorder-links">
            {take.start !== null && <button type="button" onClick={capture.clearStart}><MapPin size={11} /> Use playhead instead</button>}
            <button type="button" onClick={() => onDownload("voice")}><Download size={11} /> Voice</button>
            <button type="button" onClick={() => onDownload("transcript")} disabled={!text}><Download size={11} /> Transcript</button>
            <button type="button" onClick={() => void capture.transcribe()} disabled={status === "transcribing"}><RotateCcw size={11} /> Transcribe again</button>
            <button type="button" onClick={capture.discard}><Trash2 size={11} /> Discard</button>
          </div>
        </div>
      )}
      {error && <p className="inline-error" role="alert">{error}</p>}
    </section>
  );
}
