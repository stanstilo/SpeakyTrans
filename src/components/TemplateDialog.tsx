import { ImagePlus, Play, Trash2, Upload, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { TemplateClip } from "../lib/composeClips";
import { LANGUAGES, TRANSLATION_LANGUAGES } from "../lib/languages";
import { resolveMediaDuration } from "../lib/mediaDuration";
import { getTemplateSpots, type VideoTemplate } from "../lib/templates";
import { TemplatePreview } from "./TemplatePreview";

export type TemplateRequest = {
  template: VideoTemplate;
  texts: Record<string, string>;
  music: boolean;
  /** Montages: one clip for every spot. */
  clips: TemplateClip[];
  keepClipSound: boolean;
  /** Talking videos: a file, or null for the video already open in Studio. */
  source: { file: File; duration: number } | null;
  spokenLanguage: string;
  targetLanguage: string;
};

type Item = { id: string; file: File; kind: "video" | "photo"; duration: number; start: number; picture: HTMLCanvasElement };

type Props = {
  template: VideoTemplate;
  /** The video open in Studio, if there is one. */
  openVideo: { title: string; load: () => Promise<File> } | null;
  spokenLanguage: string;
  targetLanguage: string;
  onCreate: (request: TemplateRequest, signal: AbortSignal, onProgress: (percentage: number) => void) => Promise<void>;
  onClose: () => void;
};

function capture(source: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 480 / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Reads a video's length and a picture of it at `start`. */
async function readVideo(file: File, start: number) {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  const failed = () => new Error(`“${file.name}” can't be opened in this browser. Try an MP4 (H.264) or WebM file.`);
  const waitFor = (event: string, begin: () => void) => new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(failed()), 15_000);
    video.addEventListener(event, () => { window.clearTimeout(timer); resolve(); }, { once: true });
    video.onerror = () => { window.clearTimeout(timer); reject(failed()); };
    begin();
  });
  try {
    video.muted = true;
    video.preload = "auto";
    await waitFor("loadeddata", () => { video.src = url; });
    const duration = await resolveMediaDuration(video);
    if (!duration || !video.videoWidth) throw failed();
    const moment = Math.min(Math.max(0.05, start), Math.max(0, duration - 0.05));
    if (Math.abs(video.currentTime - moment) > 0.01) await waitFor("seeked", () => { video.currentTime = moment; });
    return { duration, picture: capture(video, video.videoWidth, video.videoHeight) };
  } finally {
    video.onerror = null;
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

async function readItem(file: File): Promise<Item> {
  const base = { id: crypto.randomUUID?.() ?? String(Math.random()), file, start: 0 };
  if (file.type.startsWith("image/")) {
    const image = await createImageBitmap(file).catch(() => { throw new Error(`“${file.name}” can't be opened. Try a JPG or PNG photo.`); });
    const picture = capture(image, image.width, image.height);
    image.close();
    return { ...base, kind: "photo", duration: 0, picture };
  }
  if (!file.type.startsWith("video/")) throw new Error(`“${file.name}” isn't a video or photo.`);
  return { ...base, kind: "video", ...await readVideo(file, 0) };
}

/** Shows a canvas that was drawn elsewhere. */
function Thumbnail({ picture }: { picture: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.width = picture.width;
    ref.current.height = picture.height;
    ref.current.getContext("2d")?.drawImage(picture, 0, 0);
  }, [picture]);
  return <canvas ref={ref} aria-hidden="true" />;
}

export function TemplateDialog({ template, openVideo, spokenLanguage, targetLanguage, onCreate, onClose }: Props) {
  const spots = useMemo(() => (template.kind === "montage" ? getTemplateSpots(template).spots : [{ start: 0, end: 0 }]), [template]);
  const [items, setItems] = useState<(Item | null)[]>(() => spots.map(() => null));
  const [texts, setTexts] = useState<Record<string, string>>(() => Object.fromEntries(template.texts.map((text) => [text.id, text.value])));
  const [music, setMusic] = useState(true);
  const [keepClipSound, setKeepClipSound] = useState(false);
  const [useOpenVideo, setUseOpenVideo] = useState(template.kind === "talk" && Boolean(openVideo));
  const [spoken, setSpoken] = useState(spokenLanguage);
  const [chosenTarget, setChosenTarget] = useState(targetLanguage);
  const targets = TRANSLATION_LANGUAGES.filter((item) => item.code !== spoken.split("-")[0]);
  const target = targets.some((item) => item.code === chosenTarget) ? chosenTarget : targets[0].code;
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const seekRequests = useRef(new Map<string, number>());
  useEffect(() => () => abortRef.current?.abort(), []);

  const talk = template.kind === "talk";
  const busy = progress !== null || reading;
  const filled = items.filter((item): item is Item => item !== null);
  const ready = talk ? useOpenVideo || filled.length > 0 : filled.length > 0;

  /** Empty spots reuse the chosen clips, moving on through longer videos so the same moment isn't repeated. */
  const planned = useMemo(() => {
    if (talk || !filled.length) return items.map((item) => (item ? { item, start: item.start } : null));
    const empty = items.filter((item) => !item).length;
    let turn = 0;
    return items.map((item, index) => {
      if (item) return { item, start: item.start };
      const source = filled[turn % filled.length];
      const round = Math.floor(turn / filled.length) + 1;
      turn += 1;
      const uses = Math.ceil(empty / filled.length) + 1;
      const room = Math.max(0, source.duration - (spots[index].end - spots[index].start));
      return { item: source, start: room ? (source.start + room * round / uses) % room : 0 };
    });
  }, [filled, items, spots, talk]);
  const pictures = useMemo(() => planned.map((entry) => entry?.item.picture ?? null), [planned]);

  const addFiles = async (files: File[]) => {
    const replace = replaceRef.current;
    replaceRef.current = null;
    setError("");
    setReading(true);
    const next = [...items];
    let extra = 0;
    try {
      for (const file of files) {
        const spot = replace !== null && file === files[0] ? replace : next.indexOf(null);
        if (spot < 0) {
          extra += 1;
          continue;
        }
        next[spot] = await readItem(file);
        setItems([...next]);
      }
      if (talk) setUseOpenVideo(false);
      if (extra) setError(`This template has ${spots.length} spots, so ${extra} ${extra === 1 ? "file was" : "files were"} left out.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That file could not be opened.");
    } finally {
      setReading(false);
    }
  };

  const choose = (spot: number | null) => {
    replaceRef.current = spot;
    fileRef.current?.click();
  };

  const moveStart = (index: number, start: number) => {
    const item = items[index];
    if (!item) return;
    setItems((current) => current.map((entry, at) => (at === index && entry ? { ...entry, start } : entry)));
    window.clearTimeout(seekRequests.current.get(item.id));
    seekRequests.current.set(item.id, window.setTimeout(() => {
      void readVideo(item.file, start).then(({ picture }) => {
        setItems((current) => current.map((entry) => (entry?.id === item.id && entry.start === start ? { ...entry, picture } : entry)));
      }).catch(() => undefined);
    }, 250));
  };

  const create = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setError("");
    setProgress(0);
    try {
      const [first] = filled;
      await onCreate({
        template, texts, music, keepClipSound,
        clips: talk ? [] : planned.flatMap((entry) => (entry ? [{ file: entry.item.file, kind: entry.item.kind, start: entry.start }] : [])),
        source: talk && !useOpenVideo && first ? { file: first.file, duration: first.duration } : null,
        spokenLanguage: spoken, targetLanguage: target,
      }, controller.signal, (percentage) => { if (!controller.signal.aborted) setProgress(percentage); });
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : "Could not build this template.");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setProgress(null);
      }
    }
  };

  /** Frees the dialog straight away; the work in progress stops at its next frame. */
  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setProgress(null);
  };

  // Listens on the page, so Escape still works when the focused button has just gone away.
  const escapeRef = useRef(() => undefined as void);
  escapeRef.current = () => { if (progress === null) onClose(); };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") escapeRef.current(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const keepFocusInside = (event: React.KeyboardEvent) => {
    if (event.key !== "Tab") return;
    const stops = [...dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled):not([tabindex='-1']), select:not(:disabled)") ?? []];
    const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
    if (document.activeElement !== edge) return;
    event.preventDefault();
    (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
  };

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section ref={dialogRef} className="template-dialog" role="dialog" aria-modal="true" aria-labelledby="template-dialog-title" onKeyDown={keepFocusInside}>
        <div className="template-dialog-preview"><TemplatePreview template={template} values={texts} pictures={pictures} playing={progress === null} /></div>
        <div className="template-dialog-form">
          <button type="button" className="share-dialog-close" onClick={onClose} disabled={progress !== null} aria-label="Close template" autoFocus><X size={17} /></button>
          <h2 id="template-dialog-title">{template.name}</h2>
          <p className="template-dialog-note">{talk ? "Add one video. It keeps its full length." : `Add up to ${spots.length} clips or photos. Empty spots reuse the ones you add.`}</p>

          <fieldset disabled={busy}>
            <legend>{talk ? "Your video" : "Your clips"}</legend>
            <div className="template-dialog-actions">
              <button type="button" className="voice-track-button" onClick={() => choose(talk ? 0 : null)} disabled={!talk && !items.includes(null)}><Upload size={13} /> {talk ? "Choose a video" : "Add clips or photos"}</button>
              {openVideo && (talk
                ? <button type="button" className="voice-track-button secondary" aria-pressed={useOpenVideo} onClick={() => { setUseOpenVideo(true); setItems([null]); }}><Play size={13} /> Use “{openVideo.title}”</button>
                : <button type="button" className="voice-track-button secondary" disabled={!items.includes(null)} onClick={() => {
                  setError("");
                  void openVideo.load().then((file) => addFiles([file])).catch(() => setError("The video open in Studio could not be read."));
                }}><Play size={13} /> Add “{openVideo.title}”</button>)}
            </div>
            <input ref={fileRef} className="visually-hidden" type="file" tabIndex={-1} accept={talk ? "video/*" : "video/*,image/jpeg,image/png,image/webp"} multiple={!talk} aria-label={talk ? "Choose a video for the template" : "Choose clips for the template"} onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) void addFiles(files);
            }} />
            {talk && useOpenVideo && openVideo && <p className="template-dialog-note">Uses “{openVideo.title}”, open in Studio, with its cuts and captions. Undo brings back how it was.</p>}
            {talk && !useOpenVideo && filled[0] && <p className="template-dialog-note">{filled[0].file.name} · {filled[0].duration.toFixed(1)} sec</p>}
            {!talk && (
              <ol className="template-spots">
                {items.map((item, index) => {
                  const seconds = spots[index].end - spots[index].start;
                  const reused = !item && planned[index];
                  return (
                    <li key={index} className={item ? "filled" : ""}>
                      <button type="button" className="template-spot-picture" onClick={() => choose(index)} aria-label={`${item ? "Replace" : "Choose"} clip ${index + 1}`}>
                        {planned[index] ? <Thumbnail picture={planned[index].item.picture} /> : <ImagePlus size={15} />}
                        <span>{seconds.toFixed(1)}s</span>
                      </button>
                      {item && <button type="button" className="template-spot-remove" onClick={() => setItems(items.map((entry, at) => (at === index ? null : entry)))} aria-label={`Remove clip ${index + 1}`}><Trash2 size={11} /></button>}
                      {item?.kind === "video" && item.duration > seconds + 0.2 && (
                        <input type="range" min={0} max={item.duration - seconds} step={0.1} value={item.start} onChange={(event) => moveStart(index, Number(event.target.value))} aria-label={`Clip ${index + 1} starts at`} title={`Starts at ${item.start.toFixed(1)} sec`} />
                      )}
                      {item?.kind === "video" && item.duration < seconds - 0.1 && <small>Short: holds its last frame</small>}
                      {reused && <small>Reused</small>}
                    </li>
                  );
                })}
              </ol>
            )}
          </fieldset>

          <fieldset disabled={busy}>
            <legend>Your words</legend>
            {template.texts.map((text) => (
              <label key={text.id} className="template-field"><span>{text.label}</span><input type="text" maxLength={60} value={texts[text.id]} onChange={(event) => setTexts((current) => ({ ...current, [text.id]: event.target.value }))} /></label>
            ))}
            {talk && <label className="template-field"><span>Spoken language</span><select value={spoken} onChange={(event) => setSpoken(event.target.value)}>{LANGUAGES.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>}
            {talk && template.bilingual && <label className="template-field"><span>Translate to</span><select value={target} onChange={(event) => setChosenTarget(event.target.value)}>{targets.map((item) => <option key={item.code} value={item.code}>{item.name}</option>)}</select></label>}
            {talk && template.bilingual && <p className="template-dialog-note">Caption text is sent to MyMemory for translation.</p>}
          </fieldset>

          <fieldset disabled={busy}>
            <legend>Sound</legend>
            {template.music && <label className="template-check"><input type="checkbox" checked={music} onChange={(event) => setMusic(event.target.checked)} /> Add the template's music{talk ? ", quiet under your voice" : ""}</label>}
            {!talk && <label className="template-check"><input type="checkbox" checked={keepClipSound} onChange={(event) => setKeepClipSound(event.target.checked)} /> Keep the sound of my clips</label>}
            {talk && !template.music && <p className="template-dialog-note">Your video keeps its own sound. This template has no music.</p>}
          </fieldset>

          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="template-dialog-footer">
            {progress === null
              ? <button type="button" className="route-primary-action" onClick={() => void create()} disabled={!ready || busy}>{reading ? "Reading files…" : "Create video"}</button>
              : <><progress value={progress} max={100} aria-label="Building your video" /><span role="status">Building {Math.round(progress)}%</span><button type="button" className="route-secondary-action" onClick={cancel}>Cancel</button></>}
          </div>
        </div>
      </section>
    </div>
  );
}
