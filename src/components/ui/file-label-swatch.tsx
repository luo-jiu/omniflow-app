import styled from 'styled-components';
import type { CSSProperties } from 'react';
import { FILE_LABEL_SWATCH_SIZE, getFileLabelSwatchColors } from '@/shared/file-label-swatch';
import type { FileLabelPresetKey } from '@/shared/file-label-presets';

const Circle = styled.span`
  display: inline-block;
  flex: none;
  background-image: radial-gradient(circle closest-side,
    var(--file-label-fill) calc(100% - 1.4px),
    var(--file-label-outline) calc(100% - 1px) calc(100% - 0.6px),
    transparent 100%);
`;

export function FileLabelSwatch({ color, presetKey, className }: {
  color: string | null | undefined;
  presetKey?: FileLabelPresetKey | null;
  className?: string;
}) {
  const { fill, outline } = getFileLabelSwatchColors(color, presetKey);
  return <Circle
    className={className}
    aria-hidden="true"
    style={{
      width: FILE_LABEL_SWATCH_SIZE,
      height: FILE_LABEL_SWATCH_SIZE,
      '--file-label-fill': fill,
      '--file-label-outline': outline,
    } as CSSProperties}
  />;
}
