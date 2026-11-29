import styled from 'styled-components';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FILE_LABEL_SWATCH_SIZE } from '@/shared/file-label-swatch';

const DOT_RADIUS = FILE_LABEL_SWATCH_SIZE / 2;
const CARD_LABEL_INSET = 8;
export const CARD_FILE_LABEL_TEXT_INSET = CARD_LABEL_INSET + 2 * FILE_LABEL_SWATCH_SIZE + 6;

const Dots = styled.span`
  display: inline-flex;
  align-items: center;
  flex: none;
  direction: ltr;
  vertical-align: middle;

  & > span + span {
    margin-left: -${DOT_RADIUS}px;
    /* Reveal the actual background in the curve between adjacent colors. */
    mask-image: radial-gradient(circle at left center, transparent ${DOT_RADIUS + 0.5}px, black ${DOT_RADIUS + 1.25}px);
  }
`;

export function FileLabelDots({ tags, className }: {
  tags: readonly FileLabelBadge[] | undefined;
  className?: string;
}) {
  if (!tags?.length) return null;
  const names = tags.map(tag => tag.name).join('、');
  return (
    <Dots className={className} role="img" aria-label={`标签：${names}`} title={names} data-file-label-dots="">
      {tags.slice(0, 3).map(tag => <FileLabelSwatch key={tag.id} color={tag.color} presetKey={tag.presetKey} />)}
    </Dots>
  );
}

export const CardFileLabelDots = styled(FileLabelDots)`
  position: absolute;
  inset-block-end: ${CARD_LABEL_INSET}px;
  inset-inline-end: ${CARD_LABEL_INSET}px;
  z-index: 3;
`;
