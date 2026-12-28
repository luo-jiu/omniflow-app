import styled from 'styled-components';
import { interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { fileResultsScrollStyles } from '@/features/file-labels/components/file-results.styles';

export const RecentFrame = styled.section`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  color: var(--app-text);
  background: var(--workspace-canvas, var(--app-bg));
  container: file-results / inline-size;
  &[hidden] { display: none; }
`;

export const RecentCount = styled.span`
  user-select: none;
  margin-inline-end: 8px;
  color: var(--app-text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

export const RecentScroll = styled.div`
  ${fileResultsScrollStyles}
  &:has(> [data-recent-skeleton]) { padding-inline: 0; }
  .recent-loading { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
  .recent-empty { margin: auto; font-size: 13px; color: var(--app-text-secondary); }
`;

export const RecentFeedback = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 16px;
  color: var(--app-text-secondary);
  font-size: 12px;
  button {
    ${interactiveItemStyles}
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-accent);
    font: inherit;
    flex-shrink: 0;
    cursor: pointer;
    padding: 4px;
  }
`;
