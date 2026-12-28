import { useEffect, useRef, useState } from "react";
import { Download, ImagePlus, LoaderCircle, Sparkles, Upload } from "lucide-react";
import {
  fetchAiMediaAsset,
  fetchAiMediaProviders,
  pollAiMediaGeneration,
  startAiMediaGeneration,
  type AiMediaJob,
  type AiMediaProvider,
  type AiMediaTask,
} from "../lib/mediaGeneration";

type Props = {
  onAttach: (file: File, task: AiMediaTask) => Promise<boolean>;
};

const taskOptions: Array<{ id: AiMediaTask; label: string; description: string }> = [
  { id: "text-to-image", label: "Text to image", description: "Generate an image from a prompt." },
  { id: "text-to-video", label: "Text to video", description: "Create a short clip from a prompt." },
  { id: "image-to-video", label: "Image to video", description: "Animate a still image into a clip." },
  { id: "music-generation", label: "AI music", description: "Create a short background music bed." },
  { id: "sound-effects", label: "AI sound effect", description: "Generate a sound from a description." },
  { id: "scene-generation", label: "Scene generation", description: "Create a visual scene or setting." },
  { id: "visual-enhancement", label: "Visual enhancement", description: "Enhance and upscale an image." },
  { id: "b-roll-generation", label: "AI B-roll", description: "Generate a short B-roll clip." },
];

const videoTasks = new Set<AiMediaTask>(["text-to-video", "image-to-video", "b-roll-generation"]);
const audioTasks = new Set<AiMediaTask>(["music-generation", "sound-effects"]);
const imageInputTasks = new Set<AiMediaTask>(["image-to-video", "visual-enhancement"]);

async function fileAsBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(bytes.length, offset + chunkSize)));
  }
  return btoa(binary);
}

export function AiMediaStudio({ onAttach }: Props) {
  const [task, setTask] = useState<AiMediaTask>("text-to-image");
  const [prompt, setPrompt] = useState("");
  const [duration, setDuration] = useState(5);
  const [aspectRatio, setAspectRatio] = useState<"16:9" | "9:16" | "1:1">("16:9");
  const [sourceImage, setSourceImage] = useState<File | null>(null);
  const [providers, setProviders] = useState<AiMediaProvider[]>([]);
  const [job, setJob] = useState<AiMediaJob | null>(null);
  const [asset, setAsset] = useState<File | null>(null);
  const [assetUrl, setAssetUrl] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [assetLoading, setAssetLoading] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const activeTask = taskOptions.find((option) => option.id === task) ?? taskOptions[0];
  const enabledProviderCount = providers.filter((provider) => provider.tasks.includes(task)).length;
  const needsImage = imageInputTasks.has(task);
  const isVideo = videoTasks.has(task);
  const isAudio = audioTasks.has(task);
  const canAttach = !!asset && (isAudio || (!isVideo && asset.type.startsWith("image/")));

  useEffect(() => {
    let active = true;
    void fetchAiMediaProviders()
      .then((response) => { if (active) setProviders(response.providers); })
      .catch((caught: unknown) => { if (active) setError(caught instanceof Error ? caught.message : "Could not check AI media providers."); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!job || job.status !== "pending") return;
    let active = true;
    const timer = window.setTimeout(() => {
      void pollAiMediaGeneration(job.id)
        .then((updated) => {
          if (!active) return;
          setPollFailures(0);
          setError("");
          setJob(updated);
          if (updated.status === "failed") setError(updated.error || "All configured AI providers failed.");
        })
        .catch((caught: unknown) => {
          if (!active) return;
          const message = caught instanceof Error ? caught.message : "Could not check generation status.";
          setError(message);
          setPollFailures(pollFailures + 1);
          setJob((currentJob) => currentJob?.id === job.id
            ? pollFailures >= 2 ? { ...currentJob, status: "failed", error: message } : { ...currentJob }
            : currentJob);
        });
    }, 4000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [job, pollFailures]);

  useEffect(() => {
    if (!job || job.status !== "completed" || asset) return;
    let active = true;
    setAssetLoading(true);
    void fetchAiMediaAsset(job)
      .then((file) => {
        if (!active) return;
        setAsset(file);
        setAssetUrl(URL.createObjectURL(file));
      })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not retrieve the generated asset.");
      })
      .finally(() => {
        if (active) setAssetLoading(false);
      });
    return () => { active = false; };
  }, [asset, job]);

  useEffect(() => () => {
    if (assetUrl) URL.revokeObjectURL(assetUrl);
  }, [assetUrl]);

  async function generate() {
    setError("");
    setAsset(null);
    setJob(null);
    setAssetUrl("");
    setPollFailures(0);
    setBusy(true);
    try {
      const ratioDimensions = aspectRatio === "9:16"
        ? { width: 576, height: 1024 }
        : aspectRatio === "1:1"
          ? { width: 768, height: 768 }
          : { width: 1024, height: 576 };
      const input = {
        task,
        prompt: prompt.trim() || (task === "visual-enhancement" ? "Enhance image clarity, detail, and natural color." : ""),
        ...ratioDimensions,
        duration,
        aspectRatio,
        ...(needsImage && sourceImage
          ? { sourceImage: { mimeType: sourceImage.type, data: await fileAsBase64(sourceImage) } }
          : {}),
      };
      const started = await startAiMediaGeneration(input);
      setJob(started);
      if (started.status === "failed") setError(started.error || "All configured AI providers failed.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start AI media generation.");
    } finally {
      setBusy(false);
    }
  }

  async function attachAsset() {
    if (!asset) return;
    setAttaching(true);
    setError("");
    try {
      const attached = await onAttach(asset, task);
      if (!attached) return;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not add the generated asset to the project.");
    } finally {
      setAttaching(false);
    }
  }

  function handleImageChange(file?: File) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Choose a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("Input images must be 5 MiB or smaller.");
      return;
    }
    setSourceImage(file);
    setError("");
  }

  return (
    <section className="ai-media-studio" aria-labelledby="ai-media-heading">
      <div className="section-heading">
        <span className="section-icon coral"><Sparkles size={15} /></span>
        <div><h3 id="ai-media-heading">AI media studio</h3><p>Generate images, clips, music, and sound effects.</p></div>
      </div>
      <label className="field-label" htmlFor="ai-media-task">Create</label>
      <div className="select-wrap">
        <select id="ai-media-task" value={task} disabled={busy || job?.status === "pending"} onChange={(event) => {
          setTask(event.target.value as AiMediaTask);
          setAsset(null);
          setAssetUrl("");
          setJob(null);
          setError("");
        }}>
          {taskOptions.map((option) => <option value={option.id} key={option.id}>{option.label}</option>)}
        </select>
      </div>
      <p className="ai-media-description">{activeTask.description}</p>
      {needsImage && (
        <div className="ai-media-source">
          <input
            ref={fileInputRef}
            className="visually-hidden"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(event) => {
              handleImageChange(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <button type="button" className="voice-track-button secondary" onClick={() => fileInputRef.current?.click()}>
            <Upload size={12} /> {sourceImage ? sourceImage.name : "Choose input image"}
          </button>
        </div>
      )}
      <label className="field-label" htmlFor="ai-media-prompt">Prompt</label>
      <textarea
        id="ai-media-prompt"
        value={prompt}
        onChange={(event) => setPrompt(event.target.value)}
        maxLength={2000}
        rows={4}
        placeholder={task === "visual-enhancement" ? "Optional: describe the enhancement you want." : "Describe the image, motion, music, or sound you want…"}
      />
      <div className="ai-media-options">
        {!isAudio && (
          <label>Aspect ratio
            <select value={aspectRatio} onChange={(event) => setAspectRatio(event.target.value as typeof aspectRatio)}>
              <option value="16:9">Landscape · 16:9</option><option value="9:16">Portrait · 9:16</option><option value="1:1">Square · 1:1</option>
            </select>
          </label>
        )}
        {(isVideo || isAudio) && (
          <label>Length <span>{duration}s</span>
            <input type="range" min="1" max="10" step="1" value={duration} onChange={(event) => setDuration(Number(event.target.value))} />
          </label>
        )}
      </div>
      <div className="ai-media-provider-status" aria-live="polite">
        {providers.map((provider) => (
          <span className={provider.tasks.includes(task) ? "available" : ""} key={provider.id}>
            {provider.name}{provider.tasks.includes(task) ? " · configured" : ""}
          </span>
        ))}
        {providers.length === 0 && !error && <span>Checking provider configuration…</span>}
      </div>
      {providers.length > 0 && enabledProviderCount === 0 && <p className="ai-media-progress">No provider model is configured for this task. Ask the administrator to configure a model and credentials.</p>}
      <p className="ai-media-progress">Prompts and input images are sent to enabled providers. Provider billing and data-retention terms apply.</p>
      <button
        type="button"
        className="overlay-add-button ai-media-generate"
        disabled={busy || assetLoading || job?.status === "pending" || enabledProviderCount === 0 || !prompt.trim() && task !== "visual-enhancement" || needsImage && !sourceImage}
        onClick={() => void generate()}
      >
        {busy || job?.status === "pending" ? <LoaderCircle size={12} className="ai-media-spinner" /> : <Sparkles size={12} />}
        {busy ? "Starting…" : job?.status === "pending" ? `Generating with ${job.provider}…` : assetLoading ? "Loading result…" : "Generate"}
      </button>
      {job?.status === "pending" && <p className="ai-media-progress" role="status">This may take a little while. If a provider fails, the next configured provider is tried automatically.</p>}
      {job?.attempts.length ? <p className="ai-media-fallback-note">Tried: {job.attempts.map((attempt) => attempt.provider).join(" → ")}</p> : null}
      {error && <p className="inline-error" role="alert">{error}</p>}
      {asset && assetUrl && (
        <div className="ai-media-result">
          {asset.type.startsWith("image/") && <img src={assetUrl} alt="Generated media result" />}
          {asset.type.startsWith("video/") && <video src={assetUrl} controls playsInline />}
          {asset.type.startsWith("audio/") && <audio src={assetUrl} controls />}
          <div className="ai-media-result-actions">
            {canAttach && <button type="button" className="overlay-add-button" onClick={() => void attachAsset()} disabled={attaching}>
              <ImagePlus size={12} /> {attaching ? "Adding…" : "Add to project"}
            </button>}
            <a className="overlay-add-button secondary" href={assetUrl} download={asset.name}><Download size={12} /> Download</a>
          </div>
          {isVideo && <p className="ai-media-progress">Download the generated clip, then import it into a video project.</p>}
        </div>
      )}
    </section>
  );
}
