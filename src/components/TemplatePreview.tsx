import { useEffect, useMemo, useRef } from "react";
import type { Caption } from "../types";
import { createDefaultCaptionCustomization } from "../lib/captionText";
import { loadFonts } from "../lib/fonts";
import { drawCaption, drawVisualOverlays } from "../lib/renderEditedVideo";
import { buildMontage, buildTalkOverlays, getMontageDuration, getTemplateSpots, type VideoTemplate } from "../lib/templates";
import { createVideoEffectPatterns, drawVideoEffectOverlays, getCombinedVideoFilter } from "../lib/videoEffects";
import { getVideoOutputSize } from "../lib/videoTransform";
import { drawVideoTransition } from "../lib/videoTransitions";

const TALK_SECONDS = 10;
const SAMPLE_CAPTIONS: Caption[] = [
  { id: 1, text: "So here is the thing nobody tells you", translation: "Esto es lo que nadie te cuenta", translationLanguage: "es", start: 0.4, end: 4 },
  { id: 2, text: "Start small and keep showing up", translation: "Empieza poco a poco y sé constante", translationLanguage: "es", start: 4.2, end: 7.2 },
  { id: 3, text: "That is what makes the difference", translation: "Eso es lo que marca la diferencia", translationLanguage: "es", start: 7.4, end: 10 },
];

/** Stand-in footage: a simple landscape for clips, or a person talking. */
function drawSampleFootage(context: CanvasRenderingContext2D, template: VideoTemplate, index: number, time: number, width: number, height: number) {
  const [near, deep, light] = template.palette[index % template.palette.length];
  const gradient = context.createLinearGradient(0, 0, width * 0.3, height);
  gradient.addColorStop(0, near);
  gradient.addColorStop(1, deep);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
  const unit = Math.min(width, height);
  if (template.kind === "talk") {
    context.fillStyle = light;
    context.globalAlpha = 0.22;
    context.beginPath();
    context.arc(width * 0.72, height * 0.28, unit * 0.34, 0, Math.PI * 2);
    context.fill();
    context.globalAlpha = 1;
    const sway = Math.sin(time * 1.6) * unit * 0.012;
    context.fillStyle = "rgba(18,14,26,.86)";
    context.beginPath();
    context.ellipse(width / 2 + sway * 0.4, height * 0.98, unit * 0.42, height * 0.34, 0, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.ellipse(width / 2 + sway, height * 0.5, unit * 0.15, unit * 0.19, 0, 0, Math.PI * 2);
    context.fill();
    return;
  }
  const drift = Math.sin(time * 0.5 + index) * unit * 0.03;
  context.fillStyle = light;
  context.globalAlpha = 0.85;
  context.beginPath();
  context.arc(width * (0.25 + (index * 0.27) % 0.55) + drift, height * 0.3, unit * 0.13, 0, Math.PI * 2);
  context.fill();
  [0.35, 0.6].forEach((alpha, layer) => {
    context.globalAlpha = alpha;
    context.fillStyle = layer ? deep : near;
    context.beginPath();
    context.moveTo(0, height);
    for (let x = 0; x <= 24; x += 1) {
      const wave = Math.sin(x * (0.32 + layer * 0.1) + index * 2.1 + layer * 1.7 + time * 0.12);
      context.lineTo(width * x / 24, height * (0.6 + layer * 0.14 + wave * 0.06));
    }
    context.lineTo(width, height);
    context.fill();
  });
  context.globalAlpha = 1;
}

type Props = {
  template: VideoTemplate;
  values?: Record<string, string>;
  /** The user's own pictures, one for each spot, in place of the sample footage. */
  pictures?: (HTMLCanvasElement | null)[];
  playing: boolean;
};

/** Plays a template with the same drawing code as the export, so it looks like the finished video. */
export function TemplatePreview({ template, values, pictures, playing }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const picturesRef = useRef(pictures);
  picturesRef.current = pictures;
  const size = useMemo(() => {
    const full = getVideoOutputSize(template.aspect, 0, 0, false);
    return { width: Math.round(full.width / 2), height: Math.round(full.height / 2) };
  }, [template.aspect]);
  const edit = useMemo(() => {
    const texts = values ?? {};
    if (template.kind === "talk") return { overlays: buildTalkOverlays(template, texts, 0, TALK_SECONDS), transitions: [] };
    return buildMontage(template, texts, template.slots.map(() => ({ start: 0, duration: 1 })));
  }, [template, values]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const { width, height } = size;
    const patterns = createVideoEffectPatterns(context);
    const layers = [0, 1].map(() => {
      const layer = document.createElement("canvas");
      layer.width = width;
      layer.height = height;
      return layer;
    });
    const filter = getCombinedVideoFilter(template.filter, template.effects);
    const paint = (layer: HTMLCanvasElement, index: number, time: number) => {
      const target = layer.getContext("2d")!;
      const picture = picturesRef.current?.[index];
      if (picture?.width) {
        const scale = Math.max(width / picture.width, height / picture.height) * (1 + 0.01 * time);
        target.drawImage(picture, (width - picture.width * scale) / 2, (height - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
      } else drawSampleFootage(target, template, index, time, width, height);
      return layer;
    };
    const customization = template.kind === "talk" ? { ...createDefaultCaptionCustomization(), ...template.captions.customization } : null;
    const length = template.kind === "talk" ? TALK_SECONDS : getMontageDuration(template);

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      if (template.kind === "talk") {
        context.filter = filter;
        context.drawImage(paint(layers[0], 0, time), 0, 0);
        context.filter = "none";
        drawVideoEffectOverlays(context, template.effects, width, height, time, patterns);
        drawVisualOverlays(context, edit.overlays, [], [], time, width, height);
        drawCaption(context, SAMPLE_CAPTIONS, time, template.bilingual, template.bilingual, "es", template.captions.style, customization!, width, height);
        return;
      }
      const { spots, overlap } = getTemplateSpots(template);
      let index = spots.length - 1;
      while (index > 0 && time < spots[index].start - index * overlap) index -= 1;
      const within = time - (spots[index].start - index * overlap);
      const shown = spots[index].start + within;
      const transition = index > 0 && within < overlap ? edit.transitions[index - 1] : undefined;
      context.filter = filter;
      if (transition) {
        drawVideoTransition(context, paint(layers[0], index - 1, spots[index].start - spots[index - 1].start - overlap + within), paint(layers[1], index, within), transition.type, within / overlap, width, height);
      } else context.drawImage(paint(layers[0], index, within), 0, 0);
      context.filter = "none";
      drawVideoEffectOverlays(context, template.effects, width, height, time, patterns);
      if (transition) {
        drawVisualOverlays(context, edit.overlays, [], [], spots[index].start - overlap + within, width, height, 1 - within / overlap, shown);
        drawVisualOverlays(context, edit.overlays, [], [], shown, width, height, within / overlap);
      } else drawVisualOverlays(context, edit.overlays, [], [], shown, width, height);
    };

    let frame = 0;
    let stopped = false;
    if (playing && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const startedAt = performance.now();
      const tick = () => {
        draw((performance.now() - startedAt) / 1000 % length);
        frame = requestAnimationFrame(tick);
      };
      tick();
    } else {
      draw(template.poster);
      const fonts = template.texts.flatMap(({ look, value }) => (look.font ? [{ font: look.font, text: value }] : []));
      if (customization) fonts.push({ font: customization.font, text: SAMPLE_CAPTIONS[0].text });
      void loadFonts(fonts).then(() => { if (!stopped) draw(template.poster); });
    }
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [edit, playing, size, template, pictures]);

  return <canvas ref={canvasRef} width={size.width} height={size.height} className="template-canvas" role="img" aria-label={`${template.name} preview`} />;
}
