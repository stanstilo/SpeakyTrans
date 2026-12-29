import { useState } from "react";
import { ImagePlus, Upload } from "lucide-react";
import type { VideoColorGrade } from "../types";

type Props = {
  value: VideoColorGrade;
  onChange: (value: VideoColorGrade) => void;
  onEditStart: () => void;
};

export function BackgroundReplacement({ value, onChange, onEditStart }: Props) {
  const [backgroundError, setBackgroundError] = useState("");

  return (
    <section className="editor-section">
      <div className="section-heading"><span className="section-icon mint"><ImagePlus size={15} /></span><div><h3>Background replacement</h3><p>Show your own image behind you.</p></div></div>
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
  );
}
