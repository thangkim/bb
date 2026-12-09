import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

const MIN_SCALE = 0.5;
const FIT_SCALE = 1;
const FIT_SNAP = 0.03;
const MAX_SCALE = 8;
const WHEEL_ZOOM_SPEED = 0.01;

export interface ZoomTransform {
  scale: number;
  x: number;
  y: number;
}

export const IDENTITY_ZOOM: ZoomTransform = { scale: 1, x: 0, y: 0 };

export function zoomCentered(
  current: ZoomTransform,
  nextScale: number,
): ZoomTransform {
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, nextScale));
  if (Math.abs(scale - FIT_SCALE) < FIT_SNAP) return IDENTITY_ZOOM;
  if (scale < FIT_SCALE) return { scale, x: 0, y: 0 };
  return { ...current, scale };
}

const CLICK_ZOOM_FACTOR = 1.2;

export function zoomStep(
  current: ZoomTransform,
  direction: "in" | "out",
): ZoomTransform {
  const next =
    direction === "in"
      ? current.scale * CLICK_ZOOM_FACTOR
      : current.scale / CLICK_ZOOM_FACTOR;
  return zoomCentered(current, next);
}

interface GestureEventLike extends Event {
  scale: number;
  clientX: number;
  clientY: number;
}

function isGestureEvent(event: Event): event is GestureEventLike {
  return "scale" in event && typeof event.scale === "number";
}

interface ViewerHandle {
  toggleActualSize: () => void;
}

const openViewers = new Set<ViewerHandle>();

export function ZoomableImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState<ZoomTransform>(IDENTITY_ZOOM);

  useEffect(() => {
    const handle: ViewerHandle = {
      toggleActualSize: () => {
        const image = imageRef.current;
        setZoom((current) => {
          if (current.scale !== FIT_SCALE || image === null) {
            return IDENTITY_ZOOM;
          }
          const rendered = image.offsetWidth;
          if (rendered === 0 || image.naturalWidth <= rendered) {
            return IDENTITY_ZOOM;
          }
          return {
            scale: Math.min(MAX_SCALE, image.naturalWidth / rendered),
            x: 0,
            y: 0,
          };
        });
      },
    };
    openViewers.add(handle);
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Tab") event.preventDefault();
      if (
        (event.key === "f" || event.key === "F") &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        [...openViewers].at(-1) === handle
      ) {
        event.preventDefault();
        handle.toggleActualSize();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      openViewers.delete(handle);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null) return;
    const zoomTo = (scale: (current: number) => number) => {
      setZoom((current) => zoomCentered(current, scale(current.scale)));
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.ctrlKey) {
        zoomTo(
          (current) => current * Math.exp(-event.deltaY * WHEEL_ZOOM_SPEED),
        );
        return;
      }
      setZoom((current) =>
        current.scale <= FIT_SCALE
          ? current
          : {
              ...current,
              x: current.x - event.deltaX,
              y: current.y - event.deltaY,
            },
      );
    };
    let gestureCurrent = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureCurrent = 1;
    };
    const onGestureChange = (event: Event) => {
      if (!isGestureEvent(event)) return;
      event.preventDefault();
      const factor = event.scale / gestureCurrent;
      gestureCurrent = event.scale;
      zoomTo((current) => current * factor);
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    frame.addEventListener("gesturestart", onGestureStart);
    frame.addEventListener("gesturechange", onGestureChange);
    return () => {
      frame.removeEventListener("wheel", onWheel);
      frame.removeEventListener("gesturestart", onGestureStart);
      frame.removeEventListener("gesturechange", onGestureChange);
    };
  }, []);

  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    const sync = (event: KeyboardEvent) => setAltHeld(event.altKey);
    const clear = () => setAltHeld(false);
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("blur", clear);
    };
  }, []);

  const zoomed = zoom.scale !== FIT_SCALE;
  return (
    <div
      ref={frameRef}
      className="flex min-h-0 min-w-0 flex-1 items-center justify-center self-stretch"
    >
      <img
        ref={imageRef}
        src={src}
        alt={alt}
        draggable={false}
        data-zoomed={zoomed ? "true" : undefined}
        style={{
          transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`,
          transformOrigin: "center",
          maxHeight: "70vh",
          maxWidth: "70vw",
          objectFit: "contain",
          cursor: altHeld ? "zoom-out" : "zoom-in",
        }}
        className={cn("object-contain", className)}
        onClick={(event: MouseEvent<HTMLImageElement>) => {
          event.stopPropagation();
          setZoom((current) => zoomStep(current, event.altKey ? "out" : "in"));
        }}
      />
    </div>
  );
}
