import { useLayoutEffect, type MutableRefObject, type RefObject } from 'react';
import { getImageWheelInput, getPinchZoom } from '@/utils/image-wheel';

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
  rotateSteps: number;
  minZoom: number;
  maxZoom: number;
  setZoom: (zoom: number) => void;
  setOffset: (offset: Point) => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function useImageWheelGesture({
  stageRef, imageRef, zoomRef, offsetRef, active, blocked,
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
      const { deltaX, deltaY, zooming } = getImageWheelInput(event, stage);
      if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY) || (!deltaX && !deltaY)) return;

      const zoom = zoomRef.current;
      const offset = offsetRef.current;
      const nextZoom = zooming ? getPinchZoom(zoom, deltaY, minZoom, maxZoom) : zoom;
      if (zooming && zoom === nextZoom) return;

      const rotated = rotateSteps % 2 !== 0;
      const imageWidth = rotated ? image.offsetHeight : image.offsetWidth;
      const imageHeight = rotated ? image.offsetWidth : image.offsetHeight;
      const halfWidthDifference = (imageWidth * nextZoom - width) / 2;
      const limitY = Math.max(0, (imageHeight * nextZoom - height) / 2);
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
        // A portrait crossing the viewport width has zero horizontal overflow
        // for one frame. Retain the image point under the pointer through it.
        const anchorLimitX = Math.max(limitX, Math.abs(nextZoom - 1) * imageWidth / 2);
        const anchorLimitY = Math.max(limitY, Math.abs(nextZoom - 1) * imageHeight / 2);
        x = clamp(anchorX + (offset.x - anchorX) * ratio, -anchorLimitX, anchorLimitX);
        y = clamp(anchorY + (offset.y - anchorY) * ratio, -anchorLimitY, anchorLimitY);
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
  }, [active, blocked, imageRef, maxZoom, minZoom, offsetRef, rotateSteps, setOffset, setZoom, stageRef, zoomRef]);
}
