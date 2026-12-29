import { useEffect, useRef, useState, type ReactNode } from "react";
import { getTimelineTime } from "../lib/clipLayout";
import { getMediaBox, OVERLAY_MEDIA_SIZE_MIN, syncOverlayVideo } from "../lib/visualOverlays";
import type { VisualOverlay } from "../types";

type Props = {
  overlay: VisualOverlay;
  url: string;
  frameWidth: number;
  frameHeight: number;
  positionX: number;
  positionY: number;
  selected: boolean;
  mainVideoRef: React.RefObject<HTMLVideoElement>;
  currentTime: number;
  playing: boolean;
  /** Speed of the whole project. */
  speed: number;
  volume: number;
  /** How many seconds the picture and sound run behind the main video. */
  getDelay: () => number;
  dragProps: React.HTMLAttributes<HTMLDivElement>;
  renderToolbar: (media: { size: number; aspect: number }) => ReactNode;
  onResizeStart: () => void;
  onResize: (size: number) => void;
};

/** An image or a picture-in-picture video on top of the preview. */
export function MediaOverlay(props: Props) {
  const { overlay, url, frameWidth, frameHeight, positionX, positionY, selected, currentTime, playing, volume } = props;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const elementRef = useRef<HTMLVideoElement>(null);
  const resizeRef = useRef<{ pointerId: number; distance: number; size: number } | null>(null);
  const [aspect, setAspect] = useState(overlay.aspect ?? 0);
  const propsRef = useRef(props);
  propsRef.current = props;
  const isVideo = overlay.kind === "video";
  const box = getMediaBox(overlay, aspect || 1, frameWidth || 1, frameHeight || 1);

  useEffect(() => {
    if (!isVideo) return;
    const update = () => {
      const { overlay: item, mainVideoRef, currentTime: pausedTime, playing: isPlaying, getDelay, speed } = propsRef.current;
      const element = elementRef.current;
      const main = mainVideoRef.current;
      if (!element || !main) return;
      const time = isPlaying ? getTimelineTime(main) - getDelay() : pausedTime;
      // Wait along with the main video while it loads or jumps.
      const running = isPlaying && !main.paused && !main.seeking && main.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA;
      const active = syncOverlayVideo(element, item, time, running, speed);
      if (wrapperRef.current) wrapperRef.current.style.visibility = active ? "visible" : "hidden";
    };
    update();
    if (!playing) return;
    let frameId = requestAnimationFrame(function loop() {
      update();
      frameId = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(frameId);
  }, [isVideo, playing, url, playing ? 0 : currentTime, overlay.start, overlay.end, overlay.sourceOffset]);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) return;
    element.volume = Math.max(0, Math.min(1, volume));
    element.muted = volume <= 0;
  }, [volume, url]);

  // Stop the sound straight away when the overlay is removed.
  useEffect(() => {
    const element = elementRef.current;
    return () => element?.pause();
  }, []);

  const distanceFromCenter = (event: React.PointerEvent) => {
    const bounds = wrapperRef.current?.getBoundingClientRect();
    return bounds ? Math.hypot(event.clientX - (bounds.left + bounds.width / 2), event.clientY - (bounds.top + bounds.height / 2)) : 0;
  };
  const stopResize = (event: React.PointerEvent) => {
    if (resizeRef.current?.pointerId === event.pointerId) resizeRef.current = null;
  };

  return (
    <div
      ref={wrapperRef}
      className={`visual-overlay-target visual-overlay-media${selected ? " selected" : ""}`}
      style={{
        left: `${positionX}%`,
        top: `${positionY}%`,
        width: box.width,
        height: box.height,
        transform: "translate(-50%, -50%)",
        opacity: aspect ? 1 : 0,
      }}
      {...props.dragProps}
    >
      {isVideo
        ? <video
            ref={elementRef}
            src={url}
            preload="auto"
            playsInline
            style={{ borderRadius: box.radius }}
            aria-label={overlay.name || "Video overlay"}
            onLoadedMetadata={(event) => setAspect(event.currentTarget.videoWidth / Math.max(1, event.currentTarget.videoHeight) || 1)}
          />
        : <img
            src={url}
            alt={overlay.name || "Image overlay"}
            draggable={false}
            onLoad={(event) => setAspect(event.currentTarget.naturalWidth / Math.max(1, event.currentTarget.naturalHeight) || 1)}
          />}
      {selected && (
        <i
          className="visual-overlay-resize"
          title="Drag to resize"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            props.onResizeStart();
            resizeRef.current = { pointerId: event.pointerId, distance: Math.max(1, distanceFromCenter(event)), size: box.size };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const resize = resizeRef.current;
            if (!resize || resize.pointerId !== event.pointerId) return;
            event.stopPropagation();
            const size = resize.size * distanceFromCenter(event) / resize.distance;
            props.onResize(Math.round(10 * Math.max(OVERLAY_MEDIA_SIZE_MIN, Math.min(Math.max(100, resize.size), size))) / 10);
          }}
          onPointerUp={stopResize}
          onPointerCancel={stopResize}
          onLostPointerCapture={stopResize}
        />
      )}
      {props.renderToolbar({ size: box.size, aspect: aspect || 1 })}
    </div>
  );
}
