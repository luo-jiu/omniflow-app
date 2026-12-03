import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

const PanelShell = styled.aside`
  width: 100%;
  min-width: 0;
  max-width: none;
  height: 100%;
  border-left: 1px solid var(--app-border);
  background: var(--app-bg-elevated);
  display: flex;
  flex-direction: column;
  min-height: 0;

  .resource-panel-body[hidden] { display: none; }
  .resource-panel-title { flex: 1; }
  .resource-buffer-lifetime, .resource-reload-notice {
    font-size: 12px;
    line-height: 1.45;
    color: var(--app-text-secondary);
  }
  .resource-reload-notice {
    display: grid;
    gap: 6px;
    padding: 10px;
    border-bottom: 1px solid var(--app-border);
  }
  .resource-session-actions { display: flex; justify-content: flex-end; }
  .resource-session-actions .resource-panel-btn { padding-inline: 10px; }
  .resource-filter-toggle, .resource-section-disclosure {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font: inherit;
    color: var(--app-text-secondary);
  }
  .resource-filter-toggle { align-self: flex-start; font-size: 12px; cursor: pointer; }
  .resource-section-disclosure {
    min-height: 27px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
  }
  .resource-panel-options-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 28px;
    width: 28px;
    border: none;
    border-radius: 6px;
    color: var(--app-text-secondary);
    background: transparent;
    cursor: pointer;
  }
  .resource-panel-options-button:hover, .resource-panel-options-button[aria-expanded='true'] {
    background: var(--app-bg);
    color: var(--app-accent);
  }
  .resource-panel-actions .resource-panel-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    line-height: 1.25;
    padding: 3px 5px;
  }
  .resource-options {
    display: grid;
    gap: 8px;
    padding-bottom: 9px;
    border-bottom: 1px solid var(--app-border);
  }
  .resource-list-toolbar, .resource-toolkit-metrics {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }
  .resource-list-toolbar { justify-content: space-between; font-size: 12px; color: var(--app-text-secondary); }
  .resource-list-select {
    background: transparent;
    color: var(--app-accent);
    border: none;
    font-size: 11px;
    min-height: 26px;
    cursor: pointer;
  }
  .resource-card-origin {
    flex: 1;
    min-width: 0;
    color: var(--app-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
  }
  .resource-toolkit-metrics { color: var(--app-text-secondary); font-size: 11px; gap: 8px; }
  .resource-toolkit-metrics strong { color: var(--app-text); font-size: 15px; font-variant-numeric: tabular-nums; }
  .resource-panel-body > * { flex-shrink: 0; }
  .resource-panel-header {
    padding: 10px 10px 9px;
    border-bottom: 1px solid var(--app-border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .resource-panel-title-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .resource-panel-title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    color: var(--app-text);
  }

  .resource-panel-subtitle {
    margin: 0;
    font-size: 11px;
    line-height: 1.45;
    color: var(--app-text-muted);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .resource-panel-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 7px;
  }

  .resource-panel-filter {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-panel-filter-label {
    font-size: 11px;
    color: var(--app-text-muted);
    line-height: 1.4;
  }

  .resource-panel-filter-row {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .resource-panel-filter-input {
    flex: 1;
    min-width: 0;
    min-height: 30px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: var(--app-bg);
    color: var(--app-text);
    padding: 0 8px;
    font-size: 11px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  .resource-panel-filter-input:focus {
    outline: none;
    border-color: var(--app-accent);
  }

  .resource-panel-filter-reset {
    height: 30px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: transparent;
    color: var(--app-text-muted);
    cursor: pointer;
    font-size: 11px;
    flex-shrink: 0;
  }

  .resource-panel-filter-error {
    font-size: 11px;
    color: #c93c37;
    line-height: 1.5;
  }

  .resource-extension-filter {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-extension-chip {
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: var(--app-bg);
    color: var(--app-text-muted);
    cursor: pointer;
    font-size: 10px;
    font-weight: 600;
  }

  .resource-extension-chip[aria-pressed='true'],
  .resource-extension-chip.is-active {
    border-color: var(--app-accent);
    color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 8%, var(--app-bg));
  }

  .resource-panel-btn {
    min-height: 30px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: var(--app-bg);
    color: var(--app-text);
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
  }

  .resource-panel-btn.primary {
    border-color: var(--app-accent);
    background: var(--app-accent);
    color: var(--app-accent-foreground);
  }

  .resource-panel-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .resource-panel-body {
    ${workspaceScrollbarStyles}
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 9px 10px 14px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .resource-section {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .resource-section-header {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 1px 3px 0;
  }

  .resource-section-header.is-paged {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--app-bg);
  }

  .resource-section-paging {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-inline-start: auto;
    color: var(--app-text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .resource-section-paging button.resource-card-btn {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    padding: 0;
    width: 24px;
    height: 24px;
  }

  .resource-section-title-row {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .resource-section-title {
    font-size: 12px;
    font-weight: 700;
    color: var(--app-text);
  }

  .resource-section-count {
    font-size: 10px;
    line-height: 1;
    padding: 3px 6px;
    border-radius: 999px;
    background: var(--app-bg-elevated);
    color: var(--app-text-muted);
  }

  .resource-panel-empty {
    padding: 12px;
    border-radius: 8px;
    border: 1px dashed var(--app-border);
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.55;
    background: var(--app-bg);
  }

  .resource-toolkit-card {
    border: 1px solid var(--app-border);
    border-radius: 8px;
    background: var(--app-bg);
    padding: 9px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .resource-toolkit-recorder {
    display: flex;
    flex-direction: column;
    gap: 9px;

  }

  .resource-toolkit-status {
    display: flex;
    align-items: center;
    gap: 5px;
    color: var(--app-text);
    font-size: 11px;
    font-weight: 700;
  }

  .resource-toolkit-status-dot {
    width: 7px;
    height: 7px;
    border-radius: 8px;
    flex: 0 0 auto;
    background: var(--app-text-muted);
  }

  .resource-toolkit-status-dot.is-recording {
    background: var(--app-accent);
  }

  .resource-toolkit-status-dot.is-complete {
    background: var(--semi-color-success);
  }

  .resource-toolkit-track-summary {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.5;
  }

  .resource-toolkit-player-status, .resource-toolkit-export-hint {
    color: var(--app-text-secondary);
    font-size: 12px;
    line-height: 1.45;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .resource-toolkit-player-status:empty { display: none; }
  .resource-toolkit-track-group { display: grid; gap: 6px; min-width: 0; }
  .resource-toolkit-track { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .resource-toolkit-track label { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .resource-toolkit-track small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--semi-color-text-2); }
  .resource-toolkit-track button { flex: none; }
  .resource-toolkit-confirm p { margin: 0 0 6px; }
  .resource-toolkit-primary-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-toolkit-meta-value {
    font-size: 11px;
    line-height: 1.5;
    color: var(--app-text);
    word-break: break-all;
  }

  .resource-toolkit-settings {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-toolkit-toggle {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--app-text);
  }

  .resource-toolkit-toggle input {
    margin: 0;
  }

  .resource-toolkit-input-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 11px;
    color: var(--app-text);
  }

  .resource-toolkit-input {
    min-height: 30px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: var(--app-bg);
    color: var(--app-text);
    padding: 0 8px;
    font-size: 11px;
  }

  .resource-toolkit-input:focus {
    outline: none;
    border-color: var(--app-accent);
  }

  .resource-toolkit-warning {
    font-size: 11px;
    line-height: 1.5;
    color: #c93c37;
  }

  .resource-toolkit-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-toolkit-advanced {
    display: flex;
    flex-direction: column;
    gap: 7px;
    color: var(--app-text-muted);
    font-size: 11px;
  }

  .resource-toolkit-advanced summary {
    cursor: pointer;
    user-select: none;
    width: fit-content;
    color: var(--app-text);
    font-weight: 700;
  }

  .resource-toolkit-advanced[open] > * + * {
    margin-top: 8px;
  }

  .resource-card {
    border: 1px solid var(--app-border);
    border-radius: 8px;
    background: var(--app-bg);
    padding: 8px 9px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .resource-card.is-selected {
    border-color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 8%, var(--app-bg));
  }

  .resource-card-top {
    display: flex;
    align-items: flex-start;
    gap: 7px;
  }

  .resource-card-check {
    width: 18px;
    min-width: 18px;
    display: flex;
    justify-content: center;
    padding-top: 2px;
  }

  .resource-card-check input {
    width: 13px;
    height: 13px;
    margin: 0;
  }

  .resource-card-main {
    min-width: 0;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-card-title-row {
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 7px;
  }

  .resource-card-title {
    min-width: 0;
    flex: 1;
    color: var(--app-text);
    font-size: 12px;
    line-height: 1.4;
    font-weight: 650;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resource-card-size {
    flex: 0 0 auto;
    color: var(--app-text-muted);
    font-size: 10px;
    font-weight: 700;
  }

  .resource-card-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-chip {
    padding: 3px 6px;
    border-radius: 999px;
    font-size: 10px;
    line-height: 1;
    background: var(--app-bg-elevated);
    color: var(--app-text-muted);
  }

  .resource-url {
    color: var(--app-text);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-all;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  .resource-page-url {
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-all;
  }

  .resource-request-meta {
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-all;
  }

  .resource-hls-analysis {
    border: 1px dashed var(--app-border);
    border-radius: 8px;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.5;
    background: var(--app-bg-elevated);
  }

  .resource-hls-analysis strong {
    color: var(--app-text);
    font-weight: 700;
  }

  .resource-hls-analysis code {
    color: var(--app-text);
    word-break: break-all;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  .resource-card-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-card-btn {
    height: 28px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--app-border);
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
    font-size: 11px;
    font-weight: 600;
  }

  .resource-card-btn.primary {
    border-color: var(--app-accent);
    background: var(--app-accent);
    color: var(--app-accent-foreground);
  }

  .resource-card-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .resource-card-details {
    margin-left: 0;
    color: var(--app-text-muted);
    font-size: 10px;
  }

  .resource-card-details summary {
    cursor: pointer;
    user-select: none;
    width: fit-content;
    color: var(--app-text-muted);
  }

  .resource-card-details[open] {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-bulk-bar {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px;
    border: 1px solid var(--app-border);
    border-radius: 8px;
    background: color-mix(in srgb, var(--app-bg-elevated) 88%, var(--app-bg));
  }

  .resource-bulk-summary {
    min-height: 16px;
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    white-space: nowrap;
    font-size: 11px;
    font-weight: 700;
    color: var(--app-text);
  }

  .resource-bulk-status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--app-text-muted);
    font-size: 10px;
    font-weight: 600;
    line-height: 1.4;
  }

  .resource-bulk-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-bulk-bar .resource-card-btn {
    border-color: color-mix(in srgb, var(--app-text-muted) 45%, var(--app-border));
    background: color-mix(in srgb, var(--app-bg) 84%, var(--app-text) 16%);
    color: var(--app-text);
  }

  .resource-bulk-bar .resource-card-btn:not(.primary):not(:disabled):hover {
    border-color: var(--app-accent);
    color: var(--app-accent);
  }

  .resource-bulk-bar .resource-card-btn.is-active {
    border-color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 12%, var(--app-bg));
    color: var(--app-accent);
  }

  .resource-bulk-bar .resource-card-btn.primary {
    border-color: var(--app-accent);
    background: var(--app-accent);
    color: var(--app-accent-foreground);
  }

  .resource-bulk-bar .resource-card-btn:disabled {
    opacity: 0.38;
  }

  .resource-more-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding-top: 2px;
  }

`;

export default PanelShell;
