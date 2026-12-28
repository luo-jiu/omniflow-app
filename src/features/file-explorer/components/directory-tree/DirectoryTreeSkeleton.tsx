import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import { FILE_NODE_ICON_SLOT_SIZE } from '../../utils/file-node-icon-styles';

export const DirectoryTitleSkeleton = styled.div`
  flex: none;
  height: 26px;
  display: flex;
  align-items: center;
  margin-left: calc(1px + var(--tree-section-inset, 4px));
  padding-inline: var(--tree-heading-padding, 6px);

  &::before {
    content: '';
    background: var(--app-fill-strong);
    width: 76px;
    height: 12px;
    border-radius: var(--app-radius-small);
  }
`;

const Rows = styled.div`
  padding: 2px var(--tree-row-padding-end, 3px) 2px calc(var(--tree-row-padding-start, 2px) + 22px);
  pointer-events: none;

  > span {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 27px;
    max-width: 180px;
  }

  > span::before, > span::after {
    content: '';
    background: var(--app-fill-strong);
    border-radius: var(--app-radius-small);
  }

  > span::before {
    width: var(--tree-node-icon-size, ${FILE_NODE_ICON_SLOT_SIZE}px);
    height: 14px;
  }

  > span::after {
    flex: 1;
    height: 10px;
  }
`;

export function DirectoryTreeSkeleton() {
  const { t } = useI18n();
  return (
    <Rows role="status" aria-label={t('files.picker.loading')} aria-busy="true">
      {['48%', '34%', '56%', '42%', '63%'].map(width => (
        <span key={width} aria-hidden="true" style={{ width }} />
      ))}
    </Rows>
  );
}
