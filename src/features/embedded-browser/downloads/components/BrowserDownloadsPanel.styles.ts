import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

export const DownloadsToggle = styled.button`
  position: relative;

  && .download-ring {
    position: absolute;
    inset: 2px;
    width: calc(100% - 4px);
    height: calc(100% - 4px);
    fill: none;
    color: var(--app-accent);
    pointer-events: none;
  }
  .download-ring-track { stroke: var(--app-border-strong); }
  .download-ring-value { stroke: currentColor; }
  .download-ring[data-indeterminate="true"] { animation: download-ring-spin 1.6s linear infinite; }

  .download-indicator {
    position: absolute;
    right: 3px;
    top: 3px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--app-accent);
    box-shadow: 0 0 0 1px var(--app-bg);
  }
  @keyframes download-ring-spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) {
    .download-ring[data-indeterminate="true"] { animation: none; }
  }
`;

export const DownloadsCard = styled.section`
  display: flex;
  flex-direction: column;
  width: min(360px, 100%);
  min-width: 0;
  min-height: 0;
  max-height: inherit;
  box-sizing: border-box;
  overflow: hidden;
  color: var(--app-text);
  background: var(--app-bg-elevated);
  border: 1px solid var(--app-border-strong);
  border-radius: 14px;
  box-shadow: var(--semi-shadow-elevated, var(--app-shadow));

  > header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex: none;
    padding: 7px 10px 7px 15px;
    border-bottom: 1px solid var(--app-border);
  }
  h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }
  button {
    font: inherit;
    color: inherit;
    cursor: pointer;
    border: 0;
    background: none;
  }
  button:focus-visible {
    outline: 2px solid var(--app-focus-border);
    outline-offset: -2px;
  }
  .icon-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: 6px;
    color: var(--app-text-secondary);
  }
  .icon-action:hover, .icon-action[aria-expanded="true"] {
    color: var(--app-text);
    background: var(--app-fill-subtle);
  }
  .download-list {
    ${workspaceScrollbarStyles}
    min-height: 0;
    flex: 0 1 auto;
    max-height: 390px;
    overflow: auto;
    overscroll-behavior: contain;
    margin: 0;
    padding: 0 12px;
    list-style: none;
  }
  .download-item {
    display: grid;
    grid-template-columns: 26px minmax(0, 1fr) auto;
    align-items: start;
    gap: 2px 8px;
    padding: 10px 0;
    border-bottom: 1px solid var(--app-border);
  }
  .download-item:last-child { border-bottom: none; }
  .file-icon {
    display: grid;
    grid-column: 1;
    grid-row: 1 / span 2;
    place-items: center;
    width: 26px;
    height: 28px;
    border-radius: 6px;
    background: var(--app-panel-muted);
  }
  .file-icon img { width: 18px; height: 18px; }
  .file-name, .destination { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file-name { user-select: none; font-size: 14px; font-weight: 600; line-height: 20px; }
  .status-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 1px 8px; }
  .status-actions .primary-action { margin-inline-start: auto; }
  .item-body { grid-column: 2 / -1; min-width: 0; }
  .item-status, .destination, .error, .empty-state, footer {
    color: var(--app-text-secondary);
    font-size: 12px;
    line-height: 18px;
  }
  .item-status { font-variant-numeric: tabular-nums; }
  .destination { margin-top: 2px; }
  .error { color: var(--app-danger-text); margin-top: 3px; overflow-wrap: anywhere; }
  .progress {
    appearance: none;
    display: block;
    width: 100%;
    height: 3px;
    margin: 7px 0 3px;
    overflow: hidden;
    border: 0;
    border-radius: 2px;
    background: var(--app-fill-strong);
  }
  .progress::-webkit-progress-bar { border-radius: 2px; background: var(--app-fill-strong); }
  .progress::-webkit-progress-value { border-radius: 2px; background: var(--app-accent); }
  .progress:indeterminate {
    background: linear-gradient(90deg, transparent 15%, var(--app-accent) 48%, transparent 78%) var(--app-fill-strong);
    background-size: 55% 100%;
    background-repeat: no-repeat;
    animation: download-progress 1.8s ease-in-out alternate infinite;
  }
  .progress:indeterminate::-webkit-progress-bar { background: transparent; }
  @keyframes download-progress { from { background-position: -50% 0; } to { background-position: 150% 0; } }
  @media (prefers-reduced-motion: reduce) {
    .progress:indeterminate { animation: none; background-position: center; }
  }
  .more { margin: -4px 0; }
  .text-action {
    padding: 3px 7px;
    min-height: 24px;
    border-radius: 5px;
    font-size: 12px;
    line-height: 18px;
    text-align: start;
  }
  .text-action:hover { background: var(--app-fill-subtle); }
  .primary-action {
    color: var(--app-accent);
    font-weight: 550;
    background: transparent;
  }
  .primary-action:hover { background: var(--app-accent-soft); }
  .more-actions {
    grid-column: 2 / -1;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding-top: 5px;
    border-top: 1px solid var(--app-border);
  }
  .source-host {
    flex-basis: 100%;
    overflow: hidden;
    color: var(--app-text-secondary);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .destructive { color: var(--app-danger-text); }
  footer { flex: none; padding: 6px 14px; border-top: 1px solid var(--app-border); }
  .empty-state {
    display: grid;
    min-height: 64px;
    place-content: center;
    justify-items: center;
    gap: 8px;
    padding: 16px;
  }
`;
