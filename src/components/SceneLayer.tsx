import { useEffect, useRef } from "react";
import { drawScene } from "../lib/cinematicLooks";
import { getSceneFont, getSceneOptions } from "../lib/visualOverlays";
import { getTimelineTime } from "../lib/clipLayout";
import type { VisualOverlay } from "../types";

type Props = {
  scenes: VisualOverlay[];
  videoRef: React.RefObject<HTMLVideoElement>;
  processedCanvasRef: React.RefObject<HTMLCanvasElement>;
  transitionCanvasRef: React.RefObject<HTMLCanvasElement>;
  /** Whether the processed canvas is shown instead of the video. */
  processed: boolean;
  playing: boolean;
  videoDisabled: boolean;
  contain: boolean;
  filter: string;
  width: number;
  height: number;
  pixelRatio: number;
  /** How many seconds the picture runs behind the video. */
  getDelay: () => number;
};

/** Repeats the crop, zoom and tilt that CSS applies to an element in the preview. */
function applyElementTransform(context: CanvasRenderingContext2D, element: Element, width: number, height: number, pixelRatio: number) {
  const { transform } = getComputedStyle(element);
  if (!transform || transform === "none") return;
  const matrix = new DOMMatrix(transform);
  context.translate(width / 2, height / 2);
  context.transform(matrix.m11, matrix.m12, matrix.m21, matrix.m22, matrix.m41 * pixelRatio, matrix.m42 * pixelRatio);
  context.translate(-width / 2, -height / 2);
}

/** Shows intro, outro and in-between scenes over the video preview. */
export function SceneLayer(props: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const { scenes, playing, videoRef } = props;

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;
    let frameId = 0;
    let timer = 0;
    const draw = () => {
      const current = propsRef.current;
      const time = getTimelineTime(video) - (current.playing ? current.getDelay() : 0);
      const active = current.scenes.filter((scene) => time >= scene.start && time < scene.end);
      const context = canvas.getContext("2d");
      const width = Math.max(1, Math.round(current.width * current.pixelRatio));
      const height = Math.max(1, Math.round(current.height * current.pixelRatio));
      canvas.style.visibility = active.length && context ? "visible" : "hidden";
      if (!active.length || !context) return;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      const paint = (target: CanvasRenderingContext2D) => {
        target.save();
        target.fillStyle = "#111";
        target.fillRect(0, 0, width, height);
        const transition = current.transitionCanvasRef.current;
        const processed = current.processedCanvasRef.current;
        if (current.videoDisabled) {
          // Nothing to show beneath the scene.
        } else if (transition?.style.opacity === "1" && transition.width) {
          target.drawImage(transition, 0, 0, width, height);
        } else if (current.processed && processed?.width) {
          applyElementTransform(target, processed, width, height, current.pixelRatio);
          target.drawImage(processed, 0, 0, width, height);
        } else if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth) {
          applyElementTransform(target, video, width, height, current.pixelRatio);
          const scale = (current.contain ? Math.min : Math.max)(width / video.videoWidth, height / video.videoHeight);
          const drawnWidth = video.videoWidth * scale;
          const drawnHeight = video.videoHeight * scale;
          target.filter = current.filter;
          target.drawImage(video, (width - drawnWidth) / 2, (height - drawnHeight) / 2, drawnWidth, drawnHeight);
        }
        target.restore();
      };
      const scene = active[active.length - 1];
      drawScene(context, paint, getSceneOptions(scene, time, width, height));
    };
    const animate = () => {
      draw();
      frameId = requestAnimationFrame(animate);
    };
    if (playing) animate();
    else {
      draw();
      // A paused picture can still change, for example when a cutout finishes.
      timer = window.setInterval(draw, 250);
    }
    video.addEventListener("seeked", draw);
    scenes.forEach((scene) => {
      const font = getSceneFont(scene.font ?? "impact");
      void document.fonts?.load(`${font.fontWeight} 40px ${font.fontFamily}`, scene.text || undefined).then(() => { if (!playing) draw(); }, () => undefined);
    });
    return () => {
      cancelAnimationFrame(frameId);
      window.clearInterval(timer);
      video.removeEventListener("seeked", draw);
    };
  }, [scenes, playing, videoRef]);

  return <canvas ref={canvasRef} className="scene-preview-canvas" aria-hidden="true" />;
}
