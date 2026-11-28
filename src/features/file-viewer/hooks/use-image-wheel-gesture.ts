import { useLayoutEffect, type MutableRefObject, type RefObject } from 'react';

interface Point {
  x: number;
  y: number;
}

interface ImageWheelGestureOptions {
  stageRef: RefObject<HTMLElement>;
  imageRef: RefObject<HTMLImageElement>;
  zoomRef: MutableRefObject<number>;
  offsetRef: MutableRefObject<Point>;
  active: boolean;
  blocked: boolean;
  baseScale?: number;
  rotateSteps: number;
  minZoom: number;
  maxZoom: number;
  setZoom: (zoom: number) => void;
  setOffset: (offset: Point) => void;
}

const WHEEL_LINE_PIXELS = 16;
const PINCH_SCALE_DIVISOR = 100;
const MAX_WHEEL_ZOOM_EXPONENT = 0.22;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function useImageWheelGesture({
  stageRef, imageRef, zoomRef, offsetRef, active, blocked, baseScale = 1,
  rotateSteps, minZoom, maxZoom, setZoom, setOffset,
}: ImageWheelGestureOptions) {
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!active || !stage) return;

    const handleWheel = (event: WheelEvent) => {
      if (event.defaultPrevented) return;
      if (event.cancelable) event.preventDefault();
      const image = imageRef.current;
      if (blocked || !image || !image.naturalWidth || !image.naturalHeight) return;

      const width = stage.clientWidth;
      const height = stage.clientHeight;
      if (!width || !height) return;
      const lineScale = event.deltaMode === 1 ? WHEEL_LINE_PIXELS : 1;
      const deltaX = event.deltaX * (event.deltaMode === 2 ? width : lineScale);
      const deltaY = event.deltaY * (event.deltaMode === 2 ? height : lineScale);
      if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (!deltaX && !deltaY)) return;

      // Chromium sends trackpad pinches as Ctrl-modified wheel events.
      const zooming = event.ctrlKey || event.metaKey;
      const zoom = zoomRef.current;
      const offset = offsetRef.current;
      const exponent = clamp(-deltaY / PINCH_SCALE_DIVISOR, -MAX_WHEEL_ZOOM_EXPONENT, MAX_WHEEL_ZOOM_EXPONENT);
      const nextZoom = zooming ? clamp(zoom * Math.exp(exponent), minZoom, maxZoom) : zoom;
      if (zooming && zoom === nextZoom) return;

      const rotated = rotateSteps % 2 !== 0;
      const imageWidth = rotated ? image.offsetHeight : image.offsetWidth;
      const imageHeight = rotated ? image.offsetWidth : image.offsetHeight;
      const renderedScale = baseScale * nextZoom;
      const halfWidthDifference = (imageWidth * renderedScale - width) / 2;
      const limitY = Math.max(0, (imageHeight * renderedScale - height) / 2);
      // A zoomed portrait can use the side gutters while it scrolls vertically.
      // Ignore subpixel height overflow from rounding the layout dimensions.
      const limitX = limitY > 0.5 ? Math.abs(halfWidthDifference) : Math.max(0, halfWidthDifference);

      let x: number;
      let y: number;
      if (zooming) {
        const rect = stage.getBoundingClientRect();
        const anchorX = event.clientX - rect.left - rect.width / 2;
        const anchorY = event.clientY - rect.top - rect.height / 2;
        const ratio = nextZoom / zoom;
        x = clamp(anchorX + (offset.x - anchorX) * ratio, -limitX, limitX);
        y = clamp(anchorY + (offset.y - anchorY) * ratio, -limitY, limitY);
      } else {
        // A prior drag may be past an edge. Scrolling can bring it back without snapping.
        x = clamp(offset.x - deltaX, Math.min(offset.x, -limitX), Math.max(offset.x, limitX));
        y = clamp(offset.y - deltaY, Math.min(offset.y, -limitY), Math.max(offset.y, limitY));
      }

      if (nextZoom !== zoom) {
        zoomRef.current = nextZoom;
        setZoom(nextZoom);
      }
      if (x !== offset.x || y !== offset.y) {
        const nextOffset = { x, y };
        offsetRef.current = nextOffset;
        setOffset(nextOffset);
      }
    };

    // React's delegated wheel listener is passive. Claim the pinch on the image stage.
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [active, baseScale, blocked, imageRef, maxZoom, minZoom, offsetRef, rotateSteps, setOffset, setZoom, stageRef, zoomRef]);
}
