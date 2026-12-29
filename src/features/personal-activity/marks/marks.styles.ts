import styled, { css } from 'styled-components';
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { inputStyles, interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { viewerScrollUnderTabs } from '@/components/ui/workspace-scroll-fade';

export const MarkViewport = styled.section<{ $embedded?: boolean }>`
  ${workspaceScrollbarStyles}
  ${({ $embedded }) => $embedded ? css`
    max-height: min(60vh, 480px);
    overscroll-behavior: contain;
    padding: 0;
  ` : css`
    ${viewerScrollUnderTabs(16)}
    overflow-anchor: none;
    padding-inline: clamp(6px, 2%, 16px);
    padding-bottom: 24px;
  `}
  container: marks / inline-size;
  min-width: 0;
  flex: 1;
  min-height: 0;
  overflow: auto;
  color: var(--app-text);
  font-size: 13px;
  line-height: 19px;
  .mark-column {
    margin-inline: auto;
    max-width: 520px;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
  }
  .mark-column[aria-hidden='true'] { visibility: hidden; }
  .mark-feedback {
    margin: 0 auto;
    min-height: 32px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    color: var(--app-text-secondary);
    text-align: center;
    max-width: 360px;
  }
  [role='alert'] { color: var(--app-danger-text); font-size: 12px; }
  .mark-more { justify-self: center; }
`;

export const MarkGroup = styled.article`
  ${stripedListStyles}
  --striped-list-surface: transparent;
  background: var(--app-fill-subtle);
  border-radius: 12px;
  padding: 6px;
  min-width: 0;
  h2 { font: inherit; margin: 0; }
  ul { list-style: none; padding: 0; margin: 0; }
  li {
    ${stripedListRowStyles}
    height: auto;
    min-height: 40px;
    padding: 2px;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .mark-heading, .mark-link {
    ${interactiveItemStyles}
    display: flex;
    text-align: start;
    align-items: center;
    min-width: 0;
    gap: 8px;
    border: none;
    background: transparent;
    padding: 8px;
    font: inherit;
    color: inherit;
    border-radius: var(--app-radius-small);
    cursor: pointer;
  }
  .mark-heading { width: 100%; }
  .mark-heading[aria-expanded='true'] > .app-outline-icon { rotate: 90deg; }
  .mark-cover { width: 36px; height: 36px; flex: none; }
  .mark-cover img { width: 100%; height: 100%; object-fit: contain; border-radius: 5px; }
  .mark-cover img.mark-thumbnail { display: block; object-fit: cover; }
  .mark-meta { flex: 1; min-width: 0; }
  .mark-title, .mark-source {
    display: block;
    white-space: nowrap;
    text-overflow: ellipsis;
    overflow: hidden;
  }
  .mark-title { font-weight: 600; font-size: 14px; line-height: 20px; }
  .mark-source, .mark-count, .mark-item, .mark-quote { color: var(--app-text-secondary); font-size: 12px; }
  .mark-row { display: flex; align-items: center; }
  .mark-row > button:not(.mark-link) { padding: 4px; min-width: 28px; }
  .mark-link {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr);
    flex: 1;
    min-height: 36px;
    overflow-wrap: anywhere;
  }
  .mark-position { color: var(--app-accent); font-size: 12px; font-variant-numeric: tabular-nums; }
  .mark-link:disabled .mark-note { color: var(--app-text); }
  .mark-invalid { color: var(--app-text-secondary); font-size: 12px; }
  .mark-quote, .mark-link .mark-note, .mark-item { display: block; white-space: pre-wrap; }
  .mark-quote { border-inline-start: 2px solid var(--app-border-strong); padding-inline-start: 6px; }
  @container marks (width < 390px) {
    .mark-link { grid-template-columns: minmax(0, 1fr); gap: 2px; }
    .mark-row { align-items: flex-start; }
    .mark-count { max-width: 30%; overflow-wrap: anywhere; }
  }
`;

export const Editor = styled.form`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px;
  align-items: end;
  font-size: 12px;
  label { display: grid; gap: 2px; flex: 1 1 112px; min-width: 0; }
  .mark-note, small, [role='alert'] { flex-basis: 100%; }
  small { font-size: 12px; color: var(--app-text-secondary); }
  textarea { ${inputStyles} resize: vertical; min-height: 56px; }
`;
