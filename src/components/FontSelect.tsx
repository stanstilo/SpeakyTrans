import { CAPTION_FONT_GROUPS, CAPTION_FONT_OPTIONS, getCaptionFont } from "../lib/captionText";
import { loadFont } from "../lib/fonts";
import type { CaptionFont } from "../types";

type Props = {
  value: CaptionFont;
  onChange: (font: CaptionFont) => void;
  onFocus?: () => void;
};

/** A font menu that shows each name in its own font. */
export function FontSelect({ value, onChange, onFocus }: Props) {
  const selected = getCaptionFont(value);
  // Font files are only fetched once someone reaches for the menu.
  const preload = () => CAPTION_FONT_OPTIONS.forEach((font) => void loadFont(font.id, font.label));
  return (
    <select
      className="font-select"
      value={value}
      style={{ fontFamily: selected.family, fontWeight: selected.weight }}
      onPointerEnter={preload}
      onFocus={() => {
        preload();
        onFocus?.();
      }}
      onChange={(event) => onChange(event.target.value as CaptionFont)}
    >
      {CAPTION_FONT_GROUPS.map((group) => (
        <optgroup label={group} key={group}>
          {CAPTION_FONT_OPTIONS.filter((font) => font.group === group).map((font) => (
            <option value={font.id} key={font.id} style={{ fontFamily: font.family, fontWeight: font.weight }}>{font.label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
