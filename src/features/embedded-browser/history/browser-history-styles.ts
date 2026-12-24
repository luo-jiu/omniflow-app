import styled from 'styled-components';
import { stripedListRowStyles } from '@/components/ui/striped-list-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { BrowserSiteSettings } from '../components/browser-site-settings-styles';

export const HistorySurface = styled(BrowserSiteSettings)`
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  margin: 0 auto;
  max-width: 960px;
  padding: 22px clamp(12px, 3%, 28px) 12px;
  background: var(--workspace-canvas, var(--app-bg));

  .site-header { flex: none; margin-bottom: 10px; }
  .history-list {
    ${workspaceScrollbarStyles}
    min-height: 0;
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-gutter: stable;
  }
  h2 {
    margin: 12px 0 5px 8px;
    font-size: 13px;
    color: var(--app-text-secondary);
    font-weight: 600;
  }
  .history-row {
    ${stripedListRowStyles}
    display: flex;
    align-items: center;
    padding: 0 5px;
  }
  .history-row:is(:hover, :focus-within) { background: var(--app-hover-bg); }
  .history-open {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) minmax(8ch, 22%) auto;
    gap: 8px;
    align-items: center;
    min-width: 0;
    height: 100%;
    flex: 1;
    padding: 0 6px;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: inherit;
    text-align: start;
  }
  .history-title, .history-domain { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .history-domain, time { color: var(--app-text-secondary); font-size: 12px; }
  time { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .history-actions { display: flex; opacity: 0; }
  .history-actions button { width: 28px; height: 30px; padding: 0; opacity: 1; }
  .history-row:is(:hover, :focus-within) .history-actions { opacity: 1; }
  @media (hover: none) { .history-actions { opacity: 1; } }
  .history-pager {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding-top: 6px;
    color: var(--app-text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  @container browser-site-settings (max-width: 520px) {
    .history-domain { display: none; }
    .history-open { grid-template-columns: 16px minmax(0, 1fr) auto; gap: 6px; }
  }
`;
