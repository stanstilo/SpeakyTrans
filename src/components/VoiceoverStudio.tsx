import { playMedia } from "../lib/playMedia";
import { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Check, Download, Mic2, Pause, Play, Search, Sparkles, Square, Trash2, Upload, WandSparkles } from "lucide-react";
import type { Caption, VoiceoverSelection } from "../types";
import {
  cloneVoice,
  deleteCustomVoice,
  deleteVoiceAsset,
  downloadVoiceAsset,
  fetchVoiceHistory,
  fetchVoicePresets,
  fetchVoiceProviders,
  fetchVoiceUsage,
  MAX_CAPTION_SPEECH_SEGMENTS,
  previewVoice,
  type VoicePreset,
  type VoiceAssetHistory,
  type VoiceProviderId,
  type VoiceUsage,
} from "../lib/voiceApi";
import { sortCaptions } from "../lib/timeline";
import { generateSyncedVoiceover } from "../lib/syncVoiceover";
import { atRecordedTime, type SpokenTiming } from "../lib/captionTiming";

type Props = {
  captions: Caption[];
  sourceLanguage: string;
  targetLanguage: string;
  translationEnabled: boolean;
  projectId?: string;
  canGenerate: boolean;
  separatingAudio: boolean;
  playhead: number;
  canPreviewVoiceover: boolean;
  voicePreviewPlaying: boolean;
  onPreviewVoiceover: (audio: Blob | null, start: number, spoken?: SpokenTiming[]) => Promise<void>;
  onPlaybackHandlerChange: (handler: (() => Promise<void>) | null) => void;
  onVoiceSelectionChange: (selection: VoiceoverSelection | null) => void;
  onGenerated: (audio: Blob, spoken: SpokenTiming[], voiceName: string, start: number, preserveBackground: boolean) => Promise<void>;
};

const VOICE_FILTERS = ["All", "Female", "Male", "Calm", "Energetic", "Narrator", "Conversational", "Custom"] as const;
const MAX_GENERATION_CHARACTERS = 5_000;
const VOICE_SAMPLE_TEXT = "Hello, this is a preview of the selected voice.";

function captionScript(props: Pick<Props, "captions" | "translationEnabled" | "targetLanguage">) {
  return sortCaptions(props.captions)
    .filter((caption) => caption.text.trim())
    .map((caption) => props.translationEnabled
      && caption.translationLanguage === props.targetLanguage
      && caption.translation?.trim()
      ? caption.translation.trim()
      : caption.text.trim())
    .join("\n");
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function VoiceoverStudio({
  captions: shownCaptions,
  sourceLanguage,
  targetLanguage,
  translationEnabled,
  projectId,
  canGenerate,
  separatingAudio,
  playhead,
  canPreviewVoiceover,
  voicePreviewPlaying,
  onPreviewVoiceover,
  onPlaybackHandlerChange,
  onVoiceSelectionChange,
  onGenerated,
}: Props) {
  // The voice is timed to the recording. That time stays the same when a finished voice moves the captions.
  const recordedCaptions = JSON.stringify(shownCaptions.map(atRecordedTime));
  const captions = useMemo(() => JSON.parse(recordedCaptions) as Caption[], [recordedCaptions]);
  const [voices, setVoices] = useState<VoicePreset[]>([]);
  const [usage, setUsage] = useState<VoiceUsage | null>(null);
  const [history, setHistory] = useState<VoiceAssetHistory[]>([]);
  const [availableProviders, setAvailableProviders] = useState<VoiceProviderId[]>([]);
  const [separationAvailable, setSeparationAvailable] = useState(false);
  const [provider, setProvider] = useState<VoiceProviderId>("azure");
  const [selectedVoiceId, setSelectedVoiceId] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<(typeof VOICE_FILTERS)[number]>("All");
  const [script, setScript] = useState(() => captionScript({
    captions, targetLanguage, translationEnabled,
  }));
  const [pace, setPace] = useState(1);
  const [preserveBackground, setPreserveBackground] = useState(false);
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [sampleVoiceId, setSampleVoiceId] = useState("");
  const [cloning, setCloning] = useState(false);
  const [cloneName, setCloneName] = useState("");
  const [cloneFile, setCloneFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordedSample, setRecordedSample] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [generatedAudio, setGeneratedAudio] = useState<{ audio: Blob; spoken: SpokenTiming[] } | null>(null);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const previewRequestIdRef = useRef(0);
  const voicePreviewActiveRef = useRef(false);
  const automaticScriptRef = useRef(script);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sampleUrlRef = useRef("");
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState("");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sampleChunksRef = useRef<BlobPart[]>([]);
  const cloneInputRef = useRef<HTMLInputElement>(null);
  const orderedCaptions = useMemo(() => sortCaptions(captions).filter((item) => item.text.trim()), [captions]);
  const selectedVoice = voices.find((voice) => voice.id === selectedVoiceId && voice.provider === provider);

  useEffect(() => {
    onVoiceSelectionChange(selectedVoice ? {
      provider: selectedVoice.provider,
      voiceId: selectedVoice.id,
      voiceName: selectedVoice.name,
      language: selectedVoice.language === "multilingual"
        ? translationEnabled ? targetLanguage : sourceLanguage
        : selectedVoice.language,
      pace,
      preserveBackground,
    } : null);
  }, [onVoiceSelectionChange, pace, preserveBackground, selectedVoice, sourceLanguage, targetLanguage, translationEnabled]);

  useEffect(() => {
    let active = true;
    setLoadingVoices(true);
    void Promise.all([fetchVoiceProviders(), fetchVoicePresets(), fetchVoiceUsage(), fetchVoiceHistory()]).then(([catalog, voiceCatalog, currentUsage, recentAssets]) => {
      if (!active) return;
      const activeProviders = catalog.providers.filter((item) => item.available).map((item) => item.id);
      setAvailableProviders(activeProviders);
      setSeparationAvailable(catalog.separationAvailable);
      setPreserveBackground(catalog.separationAvailable);
      setVoices(voiceCatalog.voices);
      setUsage(currentUsage);
      setHistory(recentAssets);
      if (!activeProviders.includes(provider) && activeProviders[0]) setProvider(activeProviders[0]);
      setError(voiceCatalog.warnings?.join(" ") ?? "");
    }).catch((caught: unknown) => {
      if (active) setError(caught instanceof Error ? caught.message : "Could not load AI voice options.");
    }).finally(() => {
      if (active) setLoadingVoices(false);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!selectedVoiceId || voices.some((voice) => voice.id === selectedVoiceId && voice.provider === provider)) return;
    const first = voices.find((voice) => voice.provider === provider);
    setSelectedVoiceId(first?.id ?? "");
  }, [provider, selectedVoiceId, voices]);

  useEffect(() => {
    const nextScript = captionScript({
      captions, targetLanguage, translationEnabled,
    });
    setScript((current) => current === automaticScriptRef.current ? nextScript : current);
    automaticScriptRef.current = nextScript;
  }, [captions, sourceLanguage, targetLanguage, translationEnabled]);

  useEffect(() => {
    setGeneratedAudio(null);
  }, [selectedVoiceId, provider, pace, script, captions, sourceLanguage, targetLanguage, translationEnabled, projectId]);

  useEffect(() => {
    voicePreviewActiveRef.current = voicePreviewPlaying;
  }, [voicePreviewPlaying]);

  useEffect(() => () => {
    audioRef.current?.pause();
    if (sampleUrlRef.current) URL.revokeObjectURL(sampleUrlRef.current);
    recorderRef.current?.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (!recordedSample) {
      setRecordedPreviewUrl("");
      return;
    }
    const url = URL.createObjectURL(recordedSample);
    setRecordedPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [recordedSample]);

  const visibleVoices = useMemo(() => voices
    .filter((voice) => voice.provider === provider)
    .filter((voice) => filter === "All"
      || (filter === "Custom" ? voice.category === "custom" : voice.gender.toLowerCase() === filter.toLowerCase() || voice.tags.some((tag) => tag.toLowerCase() === filter.toLowerCase())))
    .filter((voice) => `${voice.name} ${voice.language} ${voice.accent} ${voice.tags.join(" ")}`.toLowerCase().includes(search.trim().toLowerCase())), [filter, provider, search, voices]);

  function setSampleFile(file: File | null) {
    setCloneFile(file);
    setRecordedSample(null);
  }

  async function removeClone(voice: VoicePreset) {
    if (!voice.customId) return;
    try {
      await deleteCustomVoice(voice.customId);
      setVoices((current) => current.filter((item) => item.customId !== voice.customId));
      setNotice(`Custom voice “${voice.name}” deleted.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete the custom voice.");
    }
  }

  async function playSample(voice: VoicePreset) {
    setError("");
    setNotice("");
    if (canPreviewVoiceover) {
      audioRef.current?.pause();
      setSampleVoiceId("");
      setProvider(voice.provider);
      setSelectedVoiceId(voice.id);
      await playVoiceoverPreview(voice);
      return;
    }

    if (sampleVoiceId === voice.id && audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setSampleVoiceId("");
      return;
    }
    audioRef.current?.pause();
    setSampleVoiceId(voice.id);
    try {
      const blob = await previewVoice(
        voice.provider,
        voice.id,
        voice.language === "multilingual" ? sourceLanguage : voice.language,
        { text: VOICE_SAMPLE_TEXT },
      );
      if (sampleUrlRef.current) URL.revokeObjectURL(sampleUrlRef.current);
      sampleUrlRef.current = URL.createObjectURL(blob);
      const audio = new Audio(sampleUrlRef.current);
      audioRef.current = audio;
      audio.onended = () => setSampleVoiceId("");
      audio.onerror = () => {
        setSampleVoiceId("");
        setError("The voice sample could not be played.");
      };
      await playMedia(audio);
    } catch (caught) {
      setSampleVoiceId("");
      setError(caught instanceof Error ? caught.message : "Could not generate this voice sample.");
    }
  }

  async function selectVoice(voice: VoicePreset) {
    const deselect = selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider;
    previewRequestIdRef.current += 1;
    setPreviewingVoice(false);
    setGeneratedAudio(null);
    audioRef.current?.pause();
    setSampleVoiceId("");
    setProvider(voice.provider);
    setSelectedVoiceId(deselect ? "" : voice.id);
    if (voicePreviewPlaying || voicePreviewActiveRef.current) {
      voicePreviewActiveRef.current = false;
      try {
        await onPreviewVoiceover(null, playhead);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Could not stop the AI voice preview.");
      }
    }
  }

  async function startRecording() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("In-app voice recording is not supported by this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"]
        .find((candidate) => MediaRecorder.isTypeSupported(candidate));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      sampleChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) sampleChunksRef.current.push(event.data);
      };
      recorder.onerror = () => setError("The voice reference could not be recorded.");
      recorder.onstop = () => {
        const blob = new Blob(sampleChunksRef.current, { type: recorder.mimeType || "audio/webm" });
        sampleChunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        if (!blob.size) {
          setError("The recorded voice sample was empty.");
          return;
        }
        const file = new File([blob], `voice-reference.${blob.type.includes("mp4") ? "m4a" : "webm"}`, { type: blob.type });
        setRecordedSample(file);
        setCloneFile(null);
        setRecording(false);
      };
      recorder.start(250);
      setRecording(true);
    } catch (caught) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError(caught instanceof Error
        ? caught.name === "NotAllowedError" ? "Microphone permission was denied." : `Could not start recording: ${caught.message}`
        : "Could not start recording.");
    }
  }

  function stopRecording() {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }

  async function createClone() {
    const file = recordedSample ?? cloneFile;
    if (!file || !cloneName.trim() || !consent) return;
    setCloning(true);
    setError("");
    setNotice("");
    try {
      const result = await cloneVoice({
        name: cloneName.trim(),
        language: sourceLanguage,
        file,
        consent,
      });
      const clone: VoicePreset = {
        id: result.voiceId,
        customId: result.id,
        name: result.name,
        provider: "elevenlabs",
        language: sourceLanguage,
        gender: "Custom",
        accent: "Custom",
        tags: ["Custom", "Cloned"],
        category: "custom",
      };
      setVoices((current) => [clone, ...current.filter((voice) => voice.id !== clone.id)]);
      setProvider("elevenlabs");
      setSelectedVoiceId(clone.id);
      setCloneName("");
      setCloneFile(null);
      setRecordedSample(null);
      setConsent(false);
      setNotice(result.requiresVerification
        ? "Clone created. ElevenLabs requires speaker verification before it can generate speech."
        : "Custom voice created and ready to use.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create the custom voice.");
    } finally {
      setCloning(false);
    }
  }

  function scriptSegments(sourceScript = script) {
    const lines = sourceScript.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length === 0) return [];
    if (orderedCaptions.length === 0) {
      return [{ text: lines.join(" "), start: Math.max(0, playhead), end: Math.max(2, lines.join(" ").length / 14) + Math.max(0, playhead) }];
    }
    const groupSize = Math.ceil(orderedCaptions.length / MAX_CAPTION_SPEECH_SEGMENTS);
    const groups = Array.from({ length: Math.ceil(orderedCaptions.length / groupSize) }, (_, index) => {
      const start = index * groupSize;
      return orderedCaptions.slice(start, start + groupSize);
    });
    if (lines.length === orderedCaptions.length) {
      return groups.map((group, index) => {
        const firstLine = index * groupSize;
        return {
          text: lines.slice(firstLine, firstLine + group.length).join(" "),
          start: group[0].start,
          end: group[group.length - 1].end,
        };
      });
    }

    const words = lines.join(" ").split(/\s+/).filter(Boolean);
    const groupWeights = groups.map((group) => group.reduce(
      (total, caption) => total + caption.text.trim().split(/\s+/).filter(Boolean).length,
      0,
    ));
    const totalWeight = groupWeights.reduce((total, weight) => total + weight, 0);
    let wordIndex = 0;
    let accumulatedWeight = 0;
    return groups.flatMap((group, index) => {
      accumulatedWeight += groupWeights[index];
      const endWord = index === groups.length - 1
        ? words.length
        : Math.round(accumulatedWeight / totalWeight * words.length);
      const text = words.slice(wordIndex, endWord).join(" ");
      wordIndex = endWord;
      return text ? [{
        text,
        start: group[0].start,
        end: group[group.length - 1].end,
      }] : [];
    });
  }

  async function playVoiceoverPreview(voiceOverride?: VoicePreset) {
    if (previewingVoice) return;
    const voice = voiceOverride ?? selectedVoice;
    const isCurrentVoice = voice?.id === selectedVoice?.id && voice?.provider === selectedVoice?.provider;
    if ((previewPlaying || voicePreviewActiveRef.current) && (!voiceOverride || isCurrentVoice)) {
      voicePreviewActiveRef.current = false;
      await onPreviewVoiceover(null, playhead);
      return;
    }
    if (previewPlaying || voicePreviewActiveRef.current) {
      voicePreviewActiveRef.current = false;
      await onPreviewVoiceover(null, playhead);
    }

    const narrationText = script.trim() || captionScript({
      captions, targetLanguage, translationEnabled,
    });
    if (!voice) {
      setError("Select an AI voice before previewing the recording.");
      return;
    }
    const segments = scriptSegments(narrationText);
    const text = segments.map((segment) => segment.text).join(" ");
    if (!text.trim()) {
      setError("Add captions or enter a script before previewing the selected AI voice.");
      return;
    }

    const previewStart = segments[0]?.start ?? Math.max(0, playhead);
    if (generatedAudio && isCurrentVoice) {
      voicePreviewActiveRef.current = true;
      try {
        await onPreviewVoiceover(generatedAudio.audio, previewStart, generatedAudio.spoken);
      } catch (caught) {
        voicePreviewActiveRef.current = false;
        setError(caught instanceof Error ? caught.message : "Could not preview the selected voice.");
      }
      return;
    }

    const requestId = ++previewRequestIdRef.current;
    setPreviewingVoice(true);
    setError("");
    setNotice("");
    try {
      const result = await generateSyncedVoiceover({
        provider: voice.provider,
        voiceId: voice.id,
        language: voice.language === "multilingual"
          ? translationEnabled ? targetLanguage : sourceLanguage
          : voice.language,
        segments,
        projectId,
        pace,
      });
      if (requestId !== previewRequestIdRef.current) return;
      setGeneratedAudio({ audio: result.audio, spoken: result.spoken });
      voicePreviewActiveRef.current = true;
      await onPreviewVoiceover(result.audio, previewStart, result.spoken);
    } catch (caught) {
      voicePreviewActiveRef.current = false;
      if (requestId === previewRequestIdRef.current) {
        setGeneratedAudio(null);
        setError(caught instanceof Error ? caught.message : "Could not preview the selected voice.");
      }
    } finally {
      if (requestId === previewRequestIdRef.current) setPreviewingVoice(false);
    }
  }

  const playVoiceoverPreviewRef = useRef(playVoiceoverPreview);
  playVoiceoverPreviewRef.current = playVoiceoverPreview;

  useEffect(() => {
    const playSelectedVoice = () => playVoiceoverPreviewRef.current();
    onPlaybackHandlerChange(playSelectedVoice);
    return () => onPlaybackHandlerChange(null);
  }, [onPlaybackHandlerChange]);

  async function generate() {
    const segments = scriptSegments();
    const text = segments.map((segment) => segment.text).join(" ");
    if (!selectedVoice || !text.trim()) return;
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      // A preview of the same script and voice is already finished speech.
      const result = generatedAudio ?? await generateSyncedVoiceover({
        provider,
        voiceId: selectedVoice.id,
        language: selectedVoice.language === "multilingual"
          ? translationEnabled ? targetLanguage : sourceLanguage
          : selectedVoice.language,
        segments,
        projectId,
        pace,
      });
      await onGenerated(result.audio, result.spoken, selectedVoice.name, segments[0].start, preserveBackground);
      setGeneratedAudio({ audio: result.audio, spoken: result.spoken });
      setNotice("AI voiceover generated and attached to the video timeline.");
      try {
        const [currentUsage, recentAssets] = await Promise.all([fetchVoiceUsage(), fetchVoiceHistory()]);
        setUsage(currentUsage);
        setHistory(recentAssets);
      } catch (caught) {
        setError(caught instanceof Error
          ? `Voiceover was attached, but usage/history could not refresh: ${caught.message}`
          : "Voiceover was attached, but usage/history could not refresh.");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not generate the AI voiceover.");
    } finally {
      setGenerating(false);
    }

  }

  async function downloadHistoryAsset(asset: VoiceAssetHistory) {
    try {
      const audio = await downloadVoiceAsset(asset.id);
      downloadBlob(audio, `speakytrans-${asset.provider}-voiceover.${asset.mime_type.includes("wav") ? "wav" : "mp3"}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not download this voice asset.");
    }
  }

  async function removeHistoryAsset(assetId: string) {
    try {
      await deleteVoiceAsset(assetId);
      setHistory((current) => current.filter((asset) => asset.id !== assetId));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not delete this voice asset.");
    }
  }

  const availableVoiceCount = voices.filter((voice) => voice.provider === provider).length;
  const canClone = availableProviders.includes("elevenlabs");
  const currentScriptCharacters = script.trim().length;
  const scriptTooLong = currentScriptCharacters > MAX_GENERATION_CHARACTERS;
  const previewText = script.trim() || captionScript({ captions, targetLanguage, translationEnabled });
  const canPlayWithVoice = Boolean(selectedVoice && previewText.trim() && !scriptTooLong);
  const previewPlaying = voicePreviewPlaying;
  return (
    <section className="editor-section ai-voice-studio" aria-labelledby="ai-voice-studio-title">
      <div className="section-heading">
        <span className="section-icon blue"><AudioLines size={15} /></span>
        <div><h3 id="ai-voice-studio-title">AI voiceover studio</h3><p>Generate synced speech or create a permitted custom voice.</p></div>
      </div>
      <div className="ai-voice-provider-row">
        <label htmlFor="ai-voice-provider">Provider</label>
        <select id="ai-voice-provider" value={provider} onChange={(event) => setProvider(event.target.value as VoiceProviderId)}>
          <option value="azure" disabled={!availableProviders.includes("azure")}>Azure · Standard</option>
          <option value="elevenlabs" disabled={!availableProviders.includes("elevenlabs")}>ElevenLabs · Premium</option>
        </select>
      </div>
      <div className="ai-voice-search">
        <Search size={13} aria-hidden="true" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search voices, language or style" aria-label="Search AI voices" />
      </div>
      <div className="ai-voice-filters" role="group" aria-label="Filter AI voices">
        {VOICE_FILTERS.map((item) => (
          <button key={item} type="button" className={filter === item ? "active" : ""} onClick={() => setFilter(item)} aria-pressed={filter === item}>{item}</button>
        ))}
      </div>
      <div className="ai-voice-list" aria-label="Voice choices">
        {loadingVoices
          ? <p className="audio-track-hint">Loading provider voices…</p>
          : visibleVoices.length === 0
            ? <p className="audio-track-hint">{availableVoiceCount === 0 ? "This provider is not configured or has no available voices." : "No voices match this search."}</p>
            : visibleVoices.map((voice) => (
              <article className={`ai-voice-card${selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider ? " selected" : ""}`} key={`${voice.provider}:${voice.id}`}>
                <button type="button" className="ai-voice-select" onClick={() => void selectVoice(voice)} aria-pressed={selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider}>
                  <span className="ai-voice-avatar" aria-hidden="true">{voice.name.slice(0, 1).toUpperCase()}</span>
                  <span className="ai-voice-copy">
                    <strong>{voice.name}</strong>
                    <small>{voice.gender} · {voice.accent} · {voice.language}</small>
                    <span>{voice.tags.slice(0, 2).join(" · ")}</span>
                  </span>
                  {selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider && <Check size={14} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="ai-voice-sample"
                  onClick={() => void playSample(voice)}
                  aria-label={canPreviewVoiceover
                    ? `${voicePreviewPlaying && selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider ? "Pause video with" : "Preview video with"} ${voice.name}`
                    : `${sampleVoiceId === voice.id ? "Stop" : "Play"} ${voice.name} sample`}
                  title={canPreviewVoiceover ? `Preview the selected video with ${voice.name}` : "Generate and play a short voice sample"}
                >
                  {canPreviewVoiceover
                    ? voicePreviewPlaying && selectedVoice?.id === voice.id && selectedVoice.provider === voice.provider ? <Pause size={13} /> : <Play size={13} />
                    : sampleVoiceId === voice.id ? <Pause size={13} /> : <Play size={13} />}
                </button>
                {voice.category === "custom" && voice.customId && (
                  <button type="button" className="ai-voice-delete" onClick={() => void removeClone(voice)} aria-label={`Delete custom voice ${voice.name}`} title="Delete custom voice"><Trash2 size={12} /></button>
                )}
              </article>
            ))}
      </div>
      <label className="field-label ai-voice-script-label" htmlFor="ai-voice-script">Script from captions</label>
      <textarea
        id="ai-voice-script"
        className="ai-voice-script"
        value={script}
        onChange={(event) => setScript(event.target.value)}
        placeholder="Transcribe or add captions first, or write your narration here."
        maxLength={MAX_GENERATION_CHARACTERS}
        rows={5}
      />
      <div className="ai-voice-meta"><span>{currentScriptCharacters.toLocaleString()} / 5,000 characters</span><span>{orderedCaptions.length} caption timings</span></div>
      {scriptTooLong && <p className="inline-error" role="alert">Shorten the script to 5,000 characters before generating.</p>}
      {translationEnabled && orderedCaptions.some((caption) => caption.translationLanguage !== targetLanguage || !caption.translation?.trim())
        && <p className="inline-note">Some translations are missing; those lines use the source captions. Confirm the script language before generating.</p>}
      <label className="ai-voice-range-label" htmlFor="ai-voice-pace"><span>Speaking pace</span><strong>{pace.toFixed(2)}×</strong></label>
      <input id="ai-voice-pace" className="ai-voice-range" type="range" min="0.7" max="1.2" step="0.05" value={pace} onChange={(event) => setPace(Number(event.target.value))} />
      <button
        type="button"
        className={`voiceover-button ai-voice-preview${previewPlaying ? " speaking" : ""}`}
        disabled={!canPreviewVoiceover || !canPlayWithVoice || previewingVoice || loadingVoices}
        onClick={() => void playVoiceoverPreview()}
        aria-label={previewPlaying ? "Pause video voice preview" : selectedVoice ? `Preview video with ${selectedVoice.name}` : "Select a voice to preview the video"}
        title={previewPlaying ? "Pause video voice preview" : selectedVoice ? `Preview video with ${selectedVoice.name}` : "Select a voice to preview the video"}
      >
        {previewingVoice ? <Sparkles size={14} className="ai-voice-spinner" /> : previewPlaying ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
        {previewingVoice ? "Preparing voice preview…" : previewPlaying ? "Pause video preview" : selectedVoice ? `Preview video with ${selectedVoice.name}` : "Select a voice to preview"}
      </button>
      <p className="inline-note">Select a voice and play the video to hear generated narration from this script and its captions. The play button beside a voice also previews the selected video when one is loaded; without a video, it plays a short voice sample. With no voice selected, the video's original audio plays.</p>
      <label className="ai-voice-preserve">
        <input type="checkbox" checked={preserveBackground} disabled={!separationAvailable || !canGenerate} onChange={(event) => setPreserveBackground(event.target.checked)} />
        <span><strong>Replace speech, keep background audio</strong><small>{separationAvailable ? "Separates vocals from music/system audio before attaching the new voice." : "Cloud Run separation is not configured; generated speech will be an overlay."}</small></span>
      </label>
      <button type="button" className="voiceover-button ai-voice-generate" disabled={!canGenerate || !selectedVoice || !script.trim() || scriptTooLong || generating || separatingAudio || loadingVoices} onClick={() => void generate()}>
        {generating || separatingAudio ? <Sparkles size={14} className="ai-voice-spinner" /> : <WandSparkles size={14} />}
        {separatingAudio ? "Separating original vocals…" : generating ? "Generating voiceover…" : "Generate & attach voiceover"}
      </button>
      <div className="ai-voice-download-row">
        {usage && <small>{usage.charactersUsed.toLocaleString()} / {usage.characterLimit.toLocaleString()} characters this month{usage.estimatedCostUsd === null ? "" : ` · est. $${usage.estimatedCostUsd.toFixed(3)}`}</small>}
        {!canGenerate && <small>Load a video and finish recording before generating.</small>}
        {generatedAudio && <button type="button" onClick={() => downloadBlob(generatedAudio.audio, `speakytrans-ai-voiceover.${generatedAudio.audio.type.includes("mp4") ? "m4a" : "mp3"}`)}><Download size={12} /> Download generated audio</button>}
      </div>
      {history.length > 0 && (
        <details className="ai-voice-history">
          <summary>Recent generated audio <span>{history.length}</span></summary>
          <div className="ai-voice-history-list">
            {history.slice(0, 5).map((asset) => (
              <div className="ai-voice-history-item" key={asset.id}>
                <span><strong>{asset.provider === "azure" ? "Azure" : asset.provider === "elevenlabs" ? "ElevenLabs" : "Vocal separation"}</strong><small>{new Date(asset.created_at).toLocaleDateString()} · {asset.character_count} characters</small></span>
                <button type="button" onClick={() => void downloadHistoryAsset(asset)} aria-label="Download saved audio" title="Download"><Download size={12} /></button>
                <button type="button" onClick={() => void removeHistoryAsset(asset.id)} aria-label="Delete saved audio" title="Delete"><Trash2 size={12} /></button>
              </div>
            ))}
          </div>
        </details>
      )}
      {error && <p className="inline-error voice-track-error" role="alert">{error}</p>}
      {notice && <p className="inline-note voice-track-error" role="status">{notice}</p>}
      <div className="ai-voice-clone">
        <div className="ai-voice-clone-heading"><strong><Mic2 size={13} /> Clone a voice</strong><small>ElevenLabs custom voices</small></div>
        <label className="field-label" htmlFor="ai-clone-name">Voice name</label>
        <input id="ai-clone-name" className="ai-voice-text-input" value={cloneName} onChange={(event) => setCloneName(event.target.value)} maxLength={80} placeholder="e.g. My narration voice" disabled={!canClone || cloning} />
        <div className="ai-voice-clone-actions">
          <button type="button" className="voice-track-button secondary" onClick={() => cloneInputRef.current?.click()} disabled={!canClone || recording || cloning}><Upload size={12} /> Upload sample</button>
          <button type="button" className={`voice-track-button secondary${recording ? " recording" : ""}`} onClick={recording ? stopRecording : () => void startRecording()} disabled={!canClone || cloning}>
            {recording ? <Square size={12} /> : <Mic2 size={12} />}{recording ? "Stop recording" : "Record sample"}
          </button>
          <input ref={cloneInputRef} className="visually-hidden" type="file" accept="audio/*" aria-label="Choose voice-cloning audio sample" onChange={(event) => {
            setSampleFile(event.target.files?.[0] ?? null);
            event.target.value = "";
          }} />
        </div>
        {(cloneFile || recordedSample) && <small className="audio-track-hint">Reference: {(recordedSample ?? cloneFile)?.name}</small>}
        {recordedSample && <audio className="ai-voice-recorded-preview" controls src={recordedPreviewUrl} />}
        <label className="ai-voice-consent">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={!canClone || cloning} />
          <span>I own this voice or have the speaker’s explicit permission to clone and use it.</span>
        </label>
        <button type="button" className="voice-track-button ai-voice-clone-button" onClick={() => void createClone()} disabled={!canClone || cloning || !cloneName.trim() || !(cloneFile || recordedSample) || !consent}>
          <Mic2 size={12} />{cloning ? "Creating custom voice…" : "Create custom voice"}
        </button>
        {!canClone && <small className="audio-track-hint">Add the ElevenLabs API key to the Cloudflare Worker to enable voice cloning.</small>}
      </div>
      <small className="ai-voice-privacy"><Upload size={11} /> Speech text and reference samples are sent to the configured provider through the authenticated Voice API.</small>
    </section>
  );
}
