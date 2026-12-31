import type { CSSProperties } from "react";
import { RotateCcw } from "lucide-react";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Where the bar fills from: 0 for a strength, or the middle for settings that go both ways. */
  neutral: number;
  /** The value the reset button goes back to. */
  resetTo: number;
  text: string;
  disabled?: boolean;
  onEditStart: () => void;
  onChange: (value: number) => void;
};

/** A slider with a filled bar that shows the level, and its value beside the name. */
export function LevelSlider({ label, value, min, max, step = 1, neutral, resetTo, text, disabled, onEditStart, onChange }: Props) {
  const position = (level: number) => (level - min) / (max - min) * 100;
  const bar = {
    "--level-from": `${Math.min(position(neutral), position(value))}%`,
    "--level-to": `${Math.max(position(neutral), position(value))}%`,
  } as CSSProperties;
  return (
    <div className="level-slider">
      <div className="level-slider-heading">
        <span>{label}</span>
        {value !== resetTo && (
          <button type="button" disabled={disabled} onClick={() => { onEditStart(); onChange(resetTo); }} aria-label={`Reset ${label}`} title="Reset"><RotateCcw size={9} /></button>
        )}
        <output>{text}</output>
      </div>
      <div className="level-slider-track" style={bar}>
        {neutral > min && <i style={{ left: `${position(neutral)}%` }} aria-hidden="true" />}
        <input
          type="range"
          aria-label={label}
          aria-valuetext={text}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onPointerDown={onEditStart}
          onKeyDown={(event) => { if (/^(Arrow|Page|Home|End)/.test(event.key) && !event.repeat) onEditStart(); }}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      </div>
    </div>
  );
}
