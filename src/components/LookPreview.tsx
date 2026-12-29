import { useEffect, useRef } from "react";
import { drawScene } from "../lib/cinematicLooks";
import { drawVideoTransition } from "../lib/videoTransitions";
import { getSceneFont } from "../lib/visualOverlays";
import type { SceneId, VideoTransitionId } from "../types";

const WIDTH = 176;
const HEIGHT = 99;

let samples: [HTMLCanvasElement, HTMLCanvasElement] | null = null;

/** Two simple stand-in shots, so the thumbnails show each look without needing a video. */
function getSamples() {
  samples ??= ([["#2f4a7d", "#e9b384", "#1b2340"], ["#d9734f", "#7fc4b8", "#47213c"]] as const).map(([sky, light, person], index) => {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext("2d")!;
    const gradient = context.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, sky);
    gradient.addColorStop(1, light);
    context.fillStyle = gradient;
    context.fillRect(0, 0, WIDTH, HEIGHT);
    const x = WIDTH * (index ? 0.42 : 0.56);
    context.fillStyle = person;
    context.beginPath();
    context.arc(x, HEIGHT * 0.45, HEIGHT * 0.17, 0, Math.PI * 2);
    context.ellipse(x, HEIGHT, HEIGHT * 0.36, HEIGHT * 0.36, 0, 0, Math.PI * 2);
    context.fill();
    return canvas;
  }) as [HTMLCanvasElement, HTMLCanvasElement];
  return samples;
}

type Props = { transition: VideoTransitionId; scene?: undefined } | { scene: SceneId; transition?: undefined };

/** A thumbnail drawn by the real effect. It plays while the pointer or keyboard focus is on its button. */
export function LookPreview({ transition, scene }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const button = canvas?.closest("button");
    if (!canvas || !context || !button) return;
    const [first, second] = getSamples();
    const draw = (progress: number) => {
      if (transition) drawVideoTransition(context, first, second, transition, progress, WIDTH, HEIGHT);
      else {
        drawScene(context, (target) => target.drawImage(first, 0, 0, target.canvas.width, target.canvas.height), {
          scene, time: progress * 4, duration: 4, placement: "between", width: WIDTH, height: HEIGHT,
          title: "Your Title", ...getSceneFont("impact"), color: "#ffffff", fontSize: 17, positionX: 50, positionY: 70,
        });
      }
    };
    const still = scene ? 0.55 : 0.46;
    let frameId = 0;
    const start = () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      cancelAnimationFrame(frameId);
      const startedAt = performance.now();
      const length = scene ? 4000 : 1500;
      const step = () => {
        // Rest briefly on the finished frame before repeating.
        draw(Math.min(1, ((performance.now() - startedAt) % (length + 500)) / length));
        frameId = requestAnimationFrame(step);
      };
      step();
    };
    const stop = () => {
      cancelAnimationFrame(frameId);
      draw(still);
    };
    draw(still);
    button.addEventListener("pointerenter", start);
    button.addEventListener("pointerleave", stop);
    button.addEventListener("focus", start);
    button.addEventListener("blur", stop);
    return () => {
      cancelAnimationFrame(frameId);
      button.removeEventListener("pointerenter", start);
      button.removeEventListener("pointerleave", stop);
      button.removeEventListener("focus", start);
      button.removeEventListener("blur", stop);
    };
  }, [scene, transition]);

  return <canvas ref={canvasRef} className="look-preview" width={WIDTH} height={HEIGHT} aria-hidden="true" />;
}
