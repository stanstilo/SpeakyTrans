import { useEffect, useRef, useState } from "react";
import { RotateCcw, Upload } from "lucide-react";
import { DEFAULT_VIDEO_COLOR_GRADE, type VideoColorGrade } from "../types";
import { applyVideoColorGrade, getColorGradeFilter, validateCubeLut } from "../lib/colorGrading";

type Props = {
  value: VideoColorGrade;
  videoRef: React.RefObject<HTMLVideoElement>;
  onChange: (value: VideoColorGrade) => void;
  onEditStart: () => void;
};

type Scope = "waveform" | "rgb-parade" | "histogram" | "vectorscope";

const basicControls: Array<{ key: "brightness" | "exposure" | "contrast" | "saturation" | "temperature" | "tint"; label: string; min: number; max: number; step: number; suffix: string }> = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, step: 1, suffix: "%" },
  { key: "exposure", label: "Exposure", min: -3, max: 3, step: 0.05, suffix: " EV" },
  { key: "contrast", label: "Contrast", min: 0, max: 200, step: 1, suffix: "%" },
  { key: "saturation", label: "Saturation / vibrance", min: 0, max: 200, step: 1, suffix: "%" },
  { key: "temperature", label: "Temperature", min: -100, max: 100, step: 1, suffix: "" },
  { key: "tint", label: "Tint", min: -100, max: 100, step: 1, suffix: "" },
];

const wheelNames = ["shadows", "midtones", "highlights"] as const;
const channels = ["red", "green", "blue"] as const;

function drawScope(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  mode: Scope,
  grade: VideoColorGrade,
  error: (message: string) => void,
) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return;
  const width = canvas.width;
  const height = canvas.height;
  context.fillStyle = "#15151a";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "rgba(255,255,255,.12)";
  context.lineWidth = 1;
  for (let index = 1; index < 4; index += 1) {
    const position = index * height / 4;
    context.beginPath();
    context.moveTo(0, position);
    context.lineTo(width, position);
    context.stroke();
  }
  if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) return;
  const sample = document.createElement("canvas");
  sample.width = 160;
  sample.height = Math.max(1, Math.round(160 * video.videoHeight / video.videoWidth));
  const sampleContext = sample.getContext("2d", { willReadFrequently: true });
  if (!sampleContext) return;
  try {
    sampleContext.filter = getColorGradeFilter(grade);
    sampleContext.drawImage(video, 0, 0, sample.width, sample.height);
    sampleContext.filter = "none";
    applyVideoColorGrade(sampleContext, sample, grade);
    const pixels = sampleContext.getImageData(0, 0, sample.width, sample.height).data;
    if (mode === "histogram") {
      const histogram = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
      for (let index = 0; index < pixels.length; index += 4) {
        histogram[0][pixels[index]] += 1;
        histogram[1][pixels[index + 1]] += 1;
        histogram[2][pixels[index + 2]] += 1;
      }
      const maximum = Math.max(1, ...histogram.flatMap((channel) => Array.from(channel)));
      const colors = ["#ff6978", "#65d596", "#6f9fff"];
      histogram.forEach((channel, channelIndex) => {
        context.beginPath();
        context.strokeStyle = colors[channelIndex];
        channel.forEach((count, bin) => {
          const x = bin / 255 * width;
          const y = height - count / maximum * height * 0.9;
          if (bin === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        });
        context.stroke();
      });
      return;
    }
    if (mode === "vectorscope") {
      context.fillStyle = "#8bc2ff";
      for (let index = 0; index < pixels.length; index += 16) {
        const red = pixels[index] / 255;
        const green = pixels[index + 1] / 255;
        const blue = pixels[index + 2] / 255;
        const x = (0.5 + (red - (green + blue) / 2) * 0.74) * width;
        const y = (0.5 - (green - blue) * 0.64) * height;
        context.fillRect(x, y, 1, 1);
      }
      context.strokeStyle = "rgba(170,190,255,.35)";
      context.beginPath();
      context.arc(width / 2, height / 2, Math.min(width, height) * 0.36, 0, Math.PI * 2);
      context.stroke();
      return;
    }
    const columns = mode === "rgb-parade" ? 3 : 1;
    for (let x = 0; x < sample.width; x += 1) {
      for (let y = 0; y < sample.height; y += 1) {
        const offset = (y * sample.width + x) * 4;
        const channelStart = mode === "rgb-parade" ? 0 : -1;
        const channelEnd = mode === "rgb-parade" ? 3 : 0;
        for (let channel = channelStart; channel < channelEnd; channel += 1) {
          const luma = channel < 0
            ? pixels[offset] * 0.2126 + pixels[offset + 1] * 0.7152 + pixels[offset + 2] * 0.0722
            : pixels[offset + channel];
          const plotX = mode === "rgb-parade"
            ? (channel * width / 3) + x / sample.width * width / 3
            : x / sample.width * width;
          const plotY = height - luma / 255 * height;
          context.fillStyle = channel < 0 ? "rgba(140,210,255,.45)" : ["rgba(255,105,120,.55)", "rgba(101,213,150,.55)", "rgba(111,159,255,.55)"][channel];
          context.fillRect(plotX, plotY, 1, 2);
        }
      }
    }
    if (columns > 1) {
      context.strokeStyle = "rgba(255,255,255,.25)";
      context.beginPath();
      context.moveTo(width / 3, 0);
      context.lineTo(width / 3, height);
      context.moveTo(width * 2 / 3, 0);
      context.lineTo(width * 2 / 3, height);
      context.stroke();
    }
  } catch {
    error("Scopes are unavailable for this source. Use a locally loaded video file.");
  }
}

export function ColorGradePanel({ value, videoRef, onChange, onEditStart }: Props) {
  const scopeRef = useRef<HTMLCanvasElement>(null);
  const [scope, setScope] = useState<Scope>("waveform");
  const [scopeError, setScopeError] = useState("");
  const [lutError, setLutError] = useState("");
  const [backgroundError, setBackgroundError] = useState("");

  useEffect(() => {
    const canvas = scopeRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    const update = () => drawScope(canvas, video, scope, value, setScopeError);
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [scope, videoRef, value]);

  const changeNumber = (key: keyof VideoColorGrade, raw: string) => {
    onChange({ ...value, [key]: Number(raw) });
  };
  const reset = () => {
    onEditStart();
    onChange(DEFAULT_VIDEO_COLOR_GRADE);
    setLutError("");
    setBackgroundError("");
  };
  const wheelControl = (wheel: typeof wheelNames[number], channel: typeof channels[number]) => (
    <label className="motion-range color-wheel-control" key={channel}>
      <span><b>{channel[0].toUpperCase()}{channel.slice(1)}</b><output>{value[wheel][channel]}</output></span>
      <input type="range" min="-100" max="100" step="1" value={value[wheel][channel]} onPointerDown={onEditStart} onChange={(event) => onChange({
        ...value,
        [wheel]: { ...value[wheel], [channel]: Number(event.target.value) },
      })} />
    </label>
  );

  return (
    <div className="color-grade-panel">
      <section className="editor-section">
        <div className="section-heading"><span className="section-icon amber">◉</span><div><h3>Primary correction</h3><p>Adjust exposure, contrast, color, and white balance.</p></div></div>
        {basicControls.map((control) => (
          <label className="motion-range" key={control.key}>
            <span><b>{control.label}</b><output>{value[control.key]}{control.suffix}</output></span>
            <input type="range" min={control.min} max={control.max} step={control.step} value={value[control.key]} onPointerDown={onEditStart} onChange={(event) => changeNumber(control.key, event.target.value)} />
          </label>
        ))}
      </section>

      <section className="editor-section">
        <div className="section-heading"><span className="section-icon coral">◉</span><div><h3>Color wheels</h3><p>Bias shadows, midtones, and highlights by channel.</p></div></div>
        <div className="color-wheel-grid">
          {wheelNames.map((wheel) => (
            <fieldset className="color-wheel" key={wheel}>
              <legend>{wheel}</legend>
              {channels.map((channel) => wheelControl(wheel, channel))}
            </fieldset>
          ))}
        </div>
      </section>

      <section className="editor-section">
        <div className="section-heading"><span className="section-icon mint">⌁</span><div><h3>Curves and qualifier</h3><p>Adjust individual RGB curves or target a hue range.</p></div></div>
        {(["redCurve", "greenCurve", "blueCurve"] as const).map((key) => (
          <label className="motion-range" key={key}>
            <span><b>{key.replace("Curve", " curve").replace(/^./, (letter) => letter.toUpperCase())}</b><output>{value[key]}</output></span>
            <input type="range" min="-100" max="100" value={value[key]} onPointerDown={onEditStart} onChange={(event) => changeNumber(key, event.target.value)} />
          </label>
        ))}
        <label className="motion-range">
          <span><b>Hue curve</b><output>{value.hueCurve}°</output></span>
          <input type="range" min="-180" max="180" value={value.hueCurve} onPointerDown={onEditStart} onChange={(event) => changeNumber("hueCurve", event.target.value)} />
        </label>
        <label className="motion-range">
          <span><b>Hue saturation curve</b><output>{value.saturationCurve}</output></span>
          <input type="range" min="-100" max="100" value={value.saturationCurve} onPointerDown={onEditStart} onChange={(event) => changeNumber("saturationCurve", event.target.value)} />
        </label>
        <label className="editor-setting-row color-qualifier-toggle">
          <span className="editor-setting-copy"><strong>Enable color qualifier</strong><small>Adjust saturation only within a selected hue band.</small></span>
          <input type="checkbox" checked={value.qualifierEnabled} onFocus={onEditStart} onChange={(event) => onChange({ ...value, qualifierEnabled: event.target.checked })} />
        </label>
        {value.qualifierEnabled && (
          <>
            <label className="motion-range"><span><b>Hue center</b><output>{value.qualifierHue}°</output></span><input type="range" min="0" max="360" value={value.qualifierHue} onPointerDown={onEditStart} onChange={(event) => changeNumber("qualifierHue", event.target.value)} /></label>
            <label className="motion-range"><span><b>Hue width</b><output>{value.qualifierWidth}°</output></span><input type="range" min="2" max="360" value={value.qualifierWidth} onPointerDown={onEditStart} onChange={(event) => changeNumber("qualifierWidth", event.target.value)} /></label>
            <label className="motion-range"><span><b>Qualified saturation</b><output>{value.qualifierSaturation}</output></span><input type="range" min="-100" max="100" value={value.qualifierSaturation} onPointerDown={onEditStart} onChange={(event) => changeNumber("qualifierSaturation", event.target.value)} /></label>
          </>
        )}
      </section>

      <section className="editor-section">
        <div className="section-heading"><span className="section-icon amber">▦</span><div><h3>3D LUT</h3><p>Import a .cube look-up table for preview and export.</p></div></div>
        <label className="color-lut-upload">
          <Upload size={13} /> {value.lutCube ? "Replace .cube LUT" : "Import .cube LUT"}
          <input type="file" accept=".cube,text/plain" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (file.size > 2 * 1024 * 1024) {
              setLutError("LUT files must be 2 MiB or smaller.");
              return;
            }
            void file.text().then((text) => {
              validateCubeLut(text);
              onEditStart();
              onChange({ ...value, lutCube: text });
              setLutError("");
            }).catch((error: unknown) => setLutError(error instanceof Error ? error.message : "Could not read the LUT file."));
          }} />
        </label>
        {value.lutCube && <button type="button" className="setting-action-button secondary color-lut-clear" onClick={() => { onEditStart(); onChange({ ...value, lutCube: "" }); }}>Remove LUT</button>}
        {lutError && <p className="inline-error" role="alert">{lutError}</p>}
      </section>

      <section className="editor-section">
        <div className="section-heading"><span className="section-icon mint">▧</span><div><h3>Background replacement</h3><p>Replace the removed foreground background with a local image.</p></div></div>
        <label className="color-lut-upload">
          <Upload size={13} /> {value.backgroundImage?.name ?? "Choose background image"}
          <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
              setBackgroundError("Choose a JPEG, PNG, or WebP background image.");
              return;
            }
            if (file.size > 20 * 1024 * 1024) {
              setBackgroundError("Background images must be 20 MiB or smaller.");
              return;
            }
            onEditStart();
            onChange({ ...value, backgroundImage: file });
            setBackgroundError("");
          }} />
        </label>
        {value.backgroundImage && <button type="button" className="setting-action-button secondary color-lut-clear" onClick={() => {
          onEditStart();
          onChange({ ...value, backgroundImage: null });
          setBackgroundError("");
        }}>Remove background image</button>}
        {backgroundError && <p className="inline-error" role="alert">{backgroundError}</p>}
      </section>

      <section className="editor-section color-scope-section">
        <div className="section-heading"><span className="section-icon mint">▥</span><div><h3>Video scopes</h3><p>Live analysis of the current source frame.</p></div></div>
        <div className="select-wrap">
          <select aria-label="Video scope" value={scope} onChange={(event) => { setScope(event.target.value as Scope); setScopeError(""); }}>
            <option value="waveform">Waveform</option>
            <option value="rgb-parade">RGB parade</option>
            <option value="histogram">Histogram</option>
            <option value="vectorscope">Vectorscope</option>
          </select>
        </div>
        <canvas ref={scopeRef} className="color-scope-canvas" width="320" height="160" aria-label={`${scope.replace("-", " ")} monitor`} />
        {scopeError && <p className="inline-error" role="status">{scopeError}</p>}
      </section>
      <button type="button" className="setting-action-button secondary color-grade-reset" onClick={reset}><RotateCcw size={12} /> Reset color grade</button>
    </div>
  );
}
