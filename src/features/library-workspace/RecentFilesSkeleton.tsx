import type { CSSProperties } from 'react';
import styled from 'styled-components';
import { fileIconGridStyles } from '@/features/file-labels/components/file-icon-grid.styles';

const Placeholders = styled.div`
  --recent-placeholder: color-mix(in srgb, var(--app-text) 8%, transparent);
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  pointer-events: none;
  padding: 30px 10px 0;

  span {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 22px;
    margin-inline-start: 20px;
  }
  span::before, span::after {
    content: '';
    background: var(--recent-placeholder);
    border-radius: var(--app-radius-small);
  }
  span::before { width: 14px; height: 14px; }
  span::after { width: min(40%, 210px); height: 9px; }
  span:nth-child(3n + 2)::after { width: min(28%, 128px); }

  @container file-results (width <= 470px) {
    &[data-recent-skeleton='list'] span { height: 40px; }
  }

  &[data-recent-skeleton='grid'] {
    ${fileIconGridStyles}
    --file-label-preview-size: 128px;
    align-content: start;
    padding: 10px 11px 0;
    span {
      flex-direction: column;
      margin: 0;
      padding: 5px 2px;
      height: auto;
      gap: 8px;
    }
    span::before {
      width: min(100%, var(--file-label-preview-size));
      height: var(--file-label-preview-size);
      border-radius: var(--app-radius-medium);
    }
    span::after { width: 64%; margin-bottom: 4px; }
  }
`;

export function RecentFilesSkeleton({ mode = 'grid', style }: { mode?: 'grid' | 'list'; style?: CSSProperties }) {
  return <Placeholders data-recent-skeleton={mode} style={style} aria-hidden="true">
    {Array.from({ length: mode === 'grid' ? 8 : 12 }, (_, index) => <span key={index} />)}
  </Placeholders>;
}
