import { useState } from 'react';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FileLabelDots } from '@/features/file-labels/components/FileLabelDots';

interface ComicFlipImageProps {
  nodeId: number;
  onPaint?: () => void;
  src: string;
  name: string;
  zoom: number;
  quarterTurns: number;
  labels?: readonly FileLabelBadge[];
}

export function ComicFlipImage({ onPaint, nodeId, src, name, zoom, quarterTurns, labels }: ComicFlipImageProps) {
  const [ratio, setRatio] = useState(0);

  // The image fills the panel with object-fit: contain. The centered overlay
  // follows its painted rectangle, swapping width and height on quarter turns.
  const fittedWidth = `min(100cqw, ${100 * ratio}cqh)`;
  const fittedHeight = `min(100cqh, ${100 / ratio}cqw)`;
  const sideways = quarterTurns % 2 !== 0;
  return <>
    <img
      className="flip-image"
      data-comic-page-node-id={nodeId}
      src={src}
      alt={name}
      loading="eager"
      decoding="async"
      draggable={false}
      onLoad={event => {
        const { naturalWidth, naturalHeight } = event.currentTarget;
        if (naturalWidth > 0 && naturalHeight > 0) {
          setRatio(naturalWidth / naturalHeight);
          onPaint?.();
        }
      }}
      style={{ transform: `rotate(${-90 * quarterTurns}deg)` }}
    />
    {ratio > 0 && Boolean(labels?.length) && (
      <span className="flip-label-layer">
        <span className="flip-label-page" style={{
          width: sideways ? fittedHeight : fittedWidth,
          height: sideways ? fittedWidth : fittedHeight,
        }}>
          <span className="comic-page-labels" style={{ transform: `scale(${1 / zoom})` }}>
            <FileLabelDots tags={labels} />
          </span>
        </span>
      </span>
    )}
  </>;
}
