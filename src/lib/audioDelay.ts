/** Holds back the sound of media elements, so it matches a picture that needs processing time. */

const MAX_DELAY_SECONDS = 1;
/** Smaller differences than this cannot be noticed, and every adjustment slightly bends the sound. */
const TOLERANCE_SECONDS = 0.015;

type Route = { node: DelayNode; seconds: number };

let context: AudioContext | null = null;
let resuming = false;
/** A media element can only ever be connected to one audio context, so routes last as long as their element. */
const routes = new WeakMap<HTMLMediaElement, Route>();

/** Sound from another site plays as silence once it is routed through an audio context. */
function canRoute(element: HTMLMediaElement) {
  const source = element.currentSrc || element.src;
  if (!source) return false;
  return source.startsWith("blob:") || source.startsWith("data:") || new URL(source, window.location.href).origin === window.location.origin;
}

/**
 * Delays the sound of each element by `seconds`. Safe to call on every animation frame.
 * Elements are left alone until the browser allows audio, because routing them earlier would mute them.
 */
export function setAudioDelay(elements: Array<HTMLMediaElement | null>, seconds: number) {
  const present = elements.filter((element): element is HTMLMediaElement => Boolean(element));
  if (seconds <= 0 && !present.some((element) => routes.has(element))) return;
  if (typeof AudioContext === "undefined") return;
  context ??= new AudioContext({ latencyHint: "interactive" });
  if (context.state !== "running") {
    if (!resuming) {
      resuming = true;
      void context.resume().catch(() => undefined).finally(() => { resuming = false; });
    }
    return;
  }
  // The audio context adds its own short delay, which counts towards the total.
  const target = seconds <= 0
    ? 0
    : Math.min(MAX_DELAY_SECONDS, Math.max(0, seconds - context.baseLatency - (context.outputLatency || 0)));
  for (const element of present) {
    let route = routes.get(element);
    if (!route) {
      if (seconds <= 0 || !canRoute(element)) continue;
      const node = context.createDelay(MAX_DELAY_SECONDS);
      node.delayTime.value = target;
      context.createMediaElementSource(element).connect(node).connect(context.destination);
      route = { node, seconds: target };
      routes.set(element, route);
      continue;
    }
    if (route.seconds === target || (target > 0 && Math.abs(route.seconds - target) < TOLERANCE_SECONDS)) continue;
    const now = context.currentTime;
    route.node.delayTime.cancelScheduledValues(now);
    route.node.delayTime.setValueAtTime(route.node.delayTime.value, now);
    route.node.delayTime.linearRampToValueAtTime(target, now + 0.3);
    route.seconds = target;
  }
}
