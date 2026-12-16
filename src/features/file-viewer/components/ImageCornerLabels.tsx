import { useLayoutEffect, useState, type RefObject } from 'react';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FILE_LABEL_SWATCH_SIZE } from '@/shared/file-label-swatch';
import { isImageViewTransformed } from '@/utils/image-wheel';

interface ImageCornerLabelsProps {
  tags: readonly FileLabelBadge[] | undefined;
  stageRef: RefObject<HTMLElement>;
  imageRef: RefObject<HTMLImageElement>;
  zoom: number;
  offset: { x: number; y: number };
  rotateSteps: number;
}

const INSET = 8;
// The reset button is 28px square and inset 16px from the viewport edges.
const RESET_CLEARANCE = 16 + 28 + INSET;

export function ImageCornerLabels({ tags, stageRef, imageRef, zoom, offset, rotateSteps }: ImageCornerLabelsProps) {
  const [size, setSize] = useState<{ width: number; height: number; stageWidth: number; stageHeight: number }>();
  const tagged = !!tags?.length;
  const layoutWindow = useViewerLayoutWindow();
  // Measure the fitted image only on layout changes. Pinch and pan use its transform
  // without triggering a layout read or scaling the dots themselves.
  useLayoutEffect(() => {
    const image = imageRef.current;
    // A cached label can mount with the image, before React attaches the parent ref.
    const stage = stageRef.current ?? image?.parentElement;
    if (!tagged || !stage || !image) return;
    const measure = () => setSize({
      width: image.offsetWidth, height: image.offsetHeight,
      stageWidth: stage.clientWidth, stageHeight: stage.clientHeight,
    });
    measure();
    if (typeof layoutWindow.ResizeObserver === 'undefined') return;
    const observer = new layoutWindow.ResizeObserver(measure);
    observer.observe(stage);
    observer.observe(image);
    return () => observer.disconnect();
  }, [tagged, stageRef, imageRef, layoutWindow]);

  if (!tags?.length || !size) return null;
  const rotated = rotateSteps % 2 !== 0;
  const width = (rotated ? size.height : size.width) * zoom;
  const height = (rotated ? size.width : size.height) * zoom;
  const left = Math.max(0, (size.stageWidth - width) / 2 + offset.x);
  const top = Math.max(0, (size.stageHeight - height) / 2 + offset.y);
  let right = Math.max(0, (size.stageWidth - width) / 2 - offset.x) + INSET;
  let bottom = Math.max(0, (size.stageHeight - height) / 2 - offset.y) + INSET;
  const dotsWidth = FILE_LABEL_SWATCH_SIZE * (1 + (Math.min(3, tags.length) - 1) / 2);
  if (isImageViewTransformed(zoom, offset, rotateSteps) && right < RESET_CLEARANCE && bottom < RESET_CLEARANCE) {
    if (size.stageWidth - left >= RESET_CLEARANCE + dotsWidth) right = RESET_CLEARANCE;
    else bottom = RESET_CLEARANCE;
  }
  if (size.stageWidth - left - right < dotsWidth || size.stageHeight - top - bottom < FILE_LABEL_SWATCH_SIZE) return null;
  return (
    <span style={{ position: 'absolute', display: 'flex', zIndex: 3, right, bottom }}>
      <FileLabelDots tags={tags} />
    </span>
  );
}
