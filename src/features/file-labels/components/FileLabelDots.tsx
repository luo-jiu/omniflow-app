import styled from 'styled-components';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FILE_LABEL_SWATCH_SIZE } from '@/shared/file-label-swatch';
import { getListFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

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

const NamedLabels = styled.span`
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 6px;
  .file-label-names { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
`;

export function FileLabelDots({ tags, className, showNames = false }: {
  tags: readonly FileLabelBadge[] | undefined;
  className?: string;
  showNames?: boolean;
}) {
  const { locale, t } = useI18n();
  if (!tags?.length) return null;
  const names = getListFormatter(locale, { type: 'conjunction', style: 'narrow' }).format(tags.map(tag => tag.name));
  const dots = (
    <Dots className={className} role="img" aria-label={t('common.tags', { names })} title={names} data-file-label-dots="">
      {tags.slice(0, 3).map(tag => <FileLabelSwatch key={tag.id} color={tag.color} presetKey={tag.presetKey} />)}
    </Dots>
  );
  return showNames
    ? <NamedLabels title={names}>{dots}<span className="file-label-names" aria-hidden="true">{names}</span></NamedLabels>
    : dots;
}

export const CardFileLabelDots = styled(FileLabelDots)`
  position: absolute;
  inset-block-end: ${CARD_LABEL_INSET}px;
  inset-inline-end: ${CARD_LABEL_INSET}px;
  z-index: 3;
`;
