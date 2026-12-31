import { useEffect, useRef } from "react";
import { applyVideoEffects, getStopMotionHold } from "../lib/videoEffects";
import type { VideoEffectId } from "../types";

const WIDTH = 208;
const HEIGHT = 130;
/** A moment at which the moving effects are clearly visible. */
const STILL_TIME = 1.3;

let sample: HTMLCanvasElement | null = null;

/** A stand-in shot with skin, bright lights and fine detail, so every effect has something to act on. */
function getSample() {
  if (sample) return sample;
  sample = document.createElement("canvas");
  sample.width = WIDTH * 2.4;
  sample.height = HEIGHT * 2.4;
  const { width, height } = sample;
  const context = sample.getContext("2d")!;
  const sky = context.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#27406f");
  sky.addColorStop(0.45, "#b9698a");
  sky.addColorStop(0.72, "#f3a56b");
  sky.addColorStop(1, "#4a3145");
  context.fillStyle = sky;
  context.fillRect(0, 0, width, height);
  const sun = context.createRadialGradient(width * 0.76, height * 0.5, 0, width * 0.76, height * 0.5, height * 0.34);
  sun.addColorStop(0, "#fffbe6");
  sun.addColorStop(0.28, "#ffe7a8");
  sun.addColorStop(0.32, "rgba(255,205,130,.55)");
  sun.addColorStop(1, "rgba(255,180,120,0)");
  context.fillStyle = sun;
  context.fillRect(0, 0, width, height);
  // A row of buildings with lit windows.
  for (let index = 0; index < 13; index += 1) {
    const x = index * width / 12.5 - 8;
    const top = height * (0.56 + 0.13 * Math.abs(Math.sin(index * 2.3)));
    context.fillStyle = index % 2 ? "#2e2745" : "#3a2f52";
    context.fillRect(x, top, width / 13, height - top);
    context.fillStyle = "#ffd98a";
    for (let light = 0; light < 10; light += 1) {
      if (Math.sin(index * 7.1 + light * 3.7) > 0) context.fillRect(x + 6 + (light % 3) * 10, top + 9 + Math.floor(light / 3) * 13, 4, 6);
    }
  }
  const x = width * 0.38;
  context.fillStyle = "#1f8a86";
  context.beginPath();
  context.ellipse(x, height * 1.06, height * 0.36, height * 0.36, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#c98563";
  context.fillRect(x - height * 0.06, height * 0.56, height * 0.12, height * 0.18);
  context.fillStyle = "#2b1c22";
  context.beginPath();
  context.ellipse(x, height * 0.41, height * 0.175, height * 0.2, 0, 0, Math.PI * 2);
  context.fill();
  const skin = context.createLinearGradient(x - height * 0.13, 0, x + height * 0.14, 0);
  skin.addColorStop(0, "#c07f5e");
  skin.addColorStop(1, "#f0bb93");
  context.fillStyle = skin;
  context.beginPath();
  context.ellipse(x + height * 0.01, height * 0.46, height * 0.13, height * 0.165, 0, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#33211f";
  [-0.045, 0.065].forEach((side) => {
    context.beginPath();
    context.arc(x + height * side, height * 0.45, height * 0.014, 0, Math.PI * 2);
    context.fill();
  });
  context.strokeStyle = "#8c3f3c";
  context.lineWidth = height * 0.012;
  context.beginPath();
  context.arc(x + height * 0.01, height * 0.51, height * 0.045, 0.25, Math.PI - 0.25);
  context.stroke();
  return sample;
}

/** A thumbnail drawn by the real effect. It plays while the pointer or keyboard focus is on its button. */
export function EffectPreview({ effect }: { effect: VideoEffectId }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const button = canvas?.closest("button");
    if (!canvas || !context || !button) return;
    const draw = (time: number, moving: boolean) => {
      const shown = effect === "stop-motion" ? Math.floor(time / getStopMotionHold(undefined)) * getStopMotionHold(undefined) : time;
      const drift = moving ? Math.sin((shown - STILL_TIME) * 1.6) * 0.03 : 0;
      context.clearRect(0, 0, WIDTH, HEIGHT);
      context.drawImage(getSample(), (-0.04 + drift) * WIDTH, -0.04 * HEIGHT, WIDTH * 1.08, HEIGHT * 1.08);
      try {
        applyVideoEffects(context, [effect], undefined, time);
      } catch {
        // The plain picture stays; applying the effect to the video explains what is wrong.
      }
    };
    let frameId = 0;
    const start = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      cancelAnimationFrame(frameId);
      const startedAt = performance.now();
      const step = () => {
        draw(STILL_TIME + (performance.now() - startedAt) / 1000, true);
        frameId = requestAnimationFrame(step);
      };
      step();
    };
    const stop = () => {
      cancelAnimationFrame(frameId);
      draw(STILL_TIME, false);
    };
    // Preparing the effects takes a moment, so wait until the gallery is opened.
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      draw(STILL_TIME, false);
    });
    observer.observe(canvas);
    button.addEventListener("pointerenter", start);
    button.addEventListener("pointerleave", stop);
    button.addEventListener("focus", start);
    button.addEventListener("blur", stop);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frameId);
      button.removeEventListener("pointerenter", start);
      button.removeEventListener("pointerleave", stop);
      button.removeEventListener("focus", start);
      button.removeEventListener("blur", stop);
    };
  }, [effect]);

  return <canvas ref={canvasRef} className="effect-gallery-canvas" width={WIDTH} height={HEIGHT} aria-hidden="true" />;
}
