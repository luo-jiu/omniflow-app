import styled from 'styled-components';
import { listSelectionCheckboxStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';

const PanelShell = styled.aside`
  width: 100%;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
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
  .resource-session-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 28px;
    padding: 0 10px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-bg);
    font: inherit;
    font-size: 12px;
    color: var(--app-text);
    cursor: pointer;
  }
  .resource-filter-toggle, .resource-section-disclosure {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font: inherit;
    color: var(--app-text-secondary);
  }
  .resource-filter-toggle { align-self: flex-start; font-size: 12px; cursor: pointer; }
  .resource-section-disclosure {
    min-width: 0;
    min-height: 27px;
    text-align: start;
    overflow-wrap: anywhere;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
    font-size: 12px;
    font-weight: 600;
  }
  .resource-section-disclosure > .app-outline-icon {
    position: absolute;
    inset-inline-end: 0;
  }
  /* The disclosure owns the header hit area; pagination remains independently clickable. */
  .resource-section-disclosure::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: var(--app-radius-medium);
  }
  .resource-section-disclosure:focus-visible { outline: none; }
  .resource-section-disclosure:focus-visible::after {
    outline: 2px solid var(--app-focus-border);
    outline-offset: 1px;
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
  .resource-panel-body > * { flex-shrink: 0; }
  .resource-panel-header {
    flex: none;
    padding: 10px 10px 9px;
    border-bottom: 1px solid var(--app-border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .resource-panel-title-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .resource-panel-title-row > * { white-space: nowrap; }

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

  .resource-player-select {
    display: flex;
    gap: 8px;
    align-items: center;
    margin-top: 6px;
    color: var(--app-text-secondary);
    font-size: 12px;
  }
  .resource-player-select .semi-select { max-width: 76%; height: 26px; }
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
    ${stripedListStyles}
    ${fileNodeIconStyles}
    --resource-disclosure-space: 22px;
    --resource-row-inset: 8px;
    --striped-list-surface: var(--app-bg-elevated);
    --striped-list-row-height: 44px;
    min-width: 0;
  }

  .resource-section + .resource-section { margin-block-start: 5px; }

  .resource-section-header {
    display: grid;
    min-height: 30px;
    color: var(--app-text-secondary);
    font-size: 12px;
    font-weight: 600;
  }

  .resource-section-header.is-paged {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--striped-list-surface);
  }

  .resource-section-paging {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 2px;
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
    position: relative;
    padding-inline-end: var(--resource-disclosure-space);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .resource-section-count {
    font-size: 11px;
    font-weight: 400;
    color: var(--app-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .resource-section-size {
    margin-inline-start: auto;
    color: var(--app-text-secondary);
    font-size: 11px;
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
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    min-width: 0;
    color: var(--app-text);
    font-size: 12px;
    line-height: 1.45;
  }
  .resource-toolkit-card h4 {
    margin: 0;
    color: var(--app-text);
    font-size: 13px;
    line-height: 1.4;
    font-weight: 650;
  }
  .resource-toolkit-summary {
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 3px;
    padding: 8px 10px 10px;
    border-bottom: 1px solid var(--app-border);
  }
  .resource-toolkit-summary.is-complete {
    background: var(--app-success-bg);
    border-radius: var(--app-radius-small);
    border-bottom-color: transparent;
    box-shadow: inset 0 0 0 1px var(--app-success-border);
  }
  .resource-toolkit-status {
    display: flex;
    align-items: center;
    gap: 7px;
    color: var(--app-text-secondary);
    overflow-wrap: anywhere;
  }
  .resource-toolkit-status-dot {
    width: 7px;
    height: 7px;
    flex: none;
    border-radius: 50%;
    background: var(--app-text-muted);
  }
  .resource-toolkit-status-dot.is-recording { background: var(--app-accent); }
  .resource-toolkit-summary.is-complete .resource-toolkit-status { color: var(--app-success-text); }
  .resource-toolkit-summary.is-complete .resource-toolkit-status-dot { background: currentColor; }
  .resource-toolkit-summary.is-failed .resource-toolkit-status { color: var(--app-danger-text); }
  .resource-toolkit-summary.is-failed .resource-toolkit-status-dot { background: currentColor; }
  .resource-toolkit-metrics {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
    font-variant-numeric: tabular-nums;
    color: var(--app-text-secondary);
  }
  .resource-toolkit-metrics strong {
    font-size: 19px;
    font-weight: 650;
    color: var(--app-text);
  }
  .resource-toolkit-meta-value, .resource-track-format {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--app-text-secondary);
  }
  .resource-toolkit-track-group, .resource-toolkit-player {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
    padding: 10px 2px;
  }
  .resource-toolkit-track-group + .resource-toolkit-track-group { border-top: 1px solid var(--app-border); }
  .resource-track-list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .resource-toolkit-track {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 5px;
    padding: 6px;
    border-radius: var(--app-radius-small);
  }
  .resource-toolkit-track:nth-child(odd) { background: var(--app-bg); }
  .resource-track-info { min-width: 0; }
  .resource-track-name, .resource-track-description, .resource-track-actions {
    display: flex;
    align-items: center;
  }
  .resource-track-name {
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
  }
  .resource-track-name input {
    flex: none;
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--app-accent);
  }
  .resource-track-description {
    gap: 7px;
    min-width: 0;
    padding-inline-start: 22px;
    font-size: 12px;
    color: var(--app-text-secondary);
  }
  .resource-track-size { flex: none; font-variant-numeric: tabular-nums; }
  .resource-track-write-error {
    grid-column: 1 / -1;
    margin: 0;
    color: var(--app-danger-text);
    overflow-wrap: anywhere;
  }
  .resource-track-action {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
  }
  .resource-track-action:hover:not(:disabled), .resource-session-toggle:hover:not(:disabled) {
    color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 9%, var(--app-bg));
  }
  .resource-track-action:disabled, .resource-session-toggle:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .resource-track-destinations {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(105px, 100%), 1fr));
    gap: 6px;
    margin-top: 2px;
  }
  .resource-track-scope { grid-column: 1 / -1; font: inherit; color: var(--app-text-secondary); }
  .resource-toolkit-card button.resource-card-btn {
    height: auto;
    min-height: 28px;
    min-width: 0;
    padding: 4px 8px;
    border-radius: var(--app-radius-medium);
    font-size: 12px;
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .resource-toolkit-card button.resource-card-btn:not(.primary):hover:not(:disabled) {
    color: var(--app-accent);
    border-color: var(--app-accent);
  }
  .resource-toolkit-card :is(button, summary, input):focus-visible, .resource-session-toggle:focus-visible {
    outline: 2px solid var(--app-accent);
    outline-offset: -2px;
  }
  .resource-buffer-lifetime { margin: 0 2px 10px; }
  .resource-buffer-notice { margin: 6px 2px; overflow-wrap: anywhere; color: var(--app-text); }
  .resource-buffer-notice[role='alert'] { color: var(--app-danger-text); }
  .resource-toolkit-player { border-top: 1px solid var(--app-border); }
  .resource-toolkit-toggle {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    min-height: 21px;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .resource-toolkit-toggle input { flex: none; margin: 2px 0 0; accent-color: var(--app-accent); }
  .resource-toolkit-player-status, .resource-toolkit-export-hint {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--app-text-secondary);
  }
  .resource-toolkit-player-status:empty { display: none; }
  .resource-toolkit-primary-actions, .resource-toolkit-actions { display: flex; flex-wrap: wrap; gap: 6px; }
  .resource-toolkit-advanced, .resource-toolkit-cleanup { border-top: 1px solid var(--app-border); }
  .resource-toolkit-advanced summary {
    display: flex;
    gap: 6px;
    align-items: center;
    min-height: 33px;
    padding-inline: 2px;
    list-style: none;
    cursor: pointer;
    font-weight: 600;
  }
  .resource-toolkit-advanced summary::-webkit-details-marker { display: none; }
  .resource-toolkit-advanced[open] > summary .app-outline-icon { transform: rotate(90deg); }
  .resource-toolkit-settings, .resource-toolkit-track-summary {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
    padding: 2px 2px 10px;
  }
  .resource-toolkit-track-summary { color: var(--app-text-secondary); }
  .resource-toolkit-input-group { display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px; }
  .resource-toolkit-input {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    min-height: 30px;
    padding: 0 8px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-bg);
    color: var(--app-text);
    font: inherit;
  }
  .resource-toolkit-warning { overflow-wrap: anywhere; color: var(--semi-color-danger); }
  .resource-toolkit-cleanup { padding-top: 4px; }
  .resource-toolkit-cleanup .resource-list-select {
    padding: 3px 2px;
    color: var(--app-text-secondary);
    font-size: 12px;
  }
  .resource-toolkit-cleanup .resource-list-select:hover:not(:disabled) { color: var(--semi-color-danger); }
  .resource-toolkit-confirm p { margin: 0 0 5px; }
  .resource-toolkit-confirm button + button { margin-inline-start: 5px; }

  .resource-card {
    ${stripedListRowStyles}
    box-sizing: border-box;
    min-height: var(--striped-list-row-height);
    height: auto;
    padding: 4px var(--resource-row-inset);
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .resource-card-top {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .resource-card-check {
    flex: none;
    width: 20px;
    height: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .resource-card-check input {
    ${listSelectionCheckboxStyles}
  }

  .resource-card-title {
    min-width: 0;
    flex: 0 1 auto;
    color: var(--app-text);
    font-size: 13px;
    line-height: 1.4;
    font-weight: 400;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .resource-card-quality {
    flex: none;
    white-space: nowrap;
    color: var(--app-text-secondary);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .resource-card-size {
    flex: 0 0 auto;
    margin-inline-start: auto;
    margin-inline-end: calc(var(--resource-disclosure-space) - var(--resource-row-inset));
    color: var(--app-text-muted);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .resource-chip {
    max-width: 35%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--app-text-muted);
  }

  .resource-url {
    min-width: 0;
    color: var(--app-text);
    font-size: 11px;
    line-height: 1.5;
    overflow-wrap: anywhere;
    user-select: text;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }

  .resource-request-meta {
    color: var(--app-text-muted);
    font-size: 11px;
    line-height: 1.5;
    word-break: break-all;
  }

  .resource-card-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }

  .resource-card-actions .resource-card-btn {
    max-width: 100%;
    height: auto;
    min-height: 28px;
    padding-block: 3px;
    border-radius: var(--app-radius-medium);
    overflow-wrap: anywhere;
  }

  .resource-verification-result { flex-basis: 100%; }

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
    color: var(--app-text-muted);
    font-size: 10px;
  }

  .resource-card-details > summary {
    min-width: 0;
    gap: 7px;
    padding-inline-start: 3px;
    user-select: none;
    font-weight: 400;
  }

  .resource-card-details-label {
    flex: none;
    font-size: 11px;
  }

  .resource-card-process {
    flex: none;
    min-height: 22px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-accent);
    font: inherit;
    font-size: 11px;
    cursor: pointer;
  }
  .resource-card-process:hover:not(:disabled) { background: var(--semi-color-fill-0); }
  .resource-card-process:disabled { color: var(--app-text-muted); cursor: default; }

  .resource-card-details > summary .disclosure-glyph {
    order: 1;
    margin-inline: 0;
  }

  .resource-card-details[open] {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-card-detail-body, .resource-card-detail-info {
    min-width: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
  }
  .resource-card-detail-body {
    gap: 8px;
    padding-block: 4px 6px;
  }
  .resource-card-detail-info { gap: 2px; }
  .resource-card-preview {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--app-text-secondary);
    font-size: 11px;
  }
  .resource-card-preview :is(video, img) {
    display: block;
    width: 100%;
    object-fit: contain;
    border-radius: var(--app-radius-small);
  }
  .resource-card-preview video { background: black; aspect-ratio: auto 16 / 9; max-height: 50vh; }
  .resource-card-preview img { max-height: 50vh; }
  .resource-card-preview audio { width: 100%; height: 30px; }
  .resource-card-preview pre {
    ${workspaceScrollbarStyles}
    margin: 0;
    max-height: 124px;
    overflow: auto;
    white-space: pre-wrap;
  }
  .resource-card-preview small { display: block; }
  .resource-card-preview [hidden] { display: none; }

  .resource-bulk-bar {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .resource-bulk-meta {
    min-height: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 11px;
    color: var(--app-text-secondary);
  }
  .resource-bulk-meta > span { flex: none; }
  .resource-process-hint { font-size: 11px; line-height: 1.4; color: var(--app-text-secondary); }

  .resource-bulk-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .resource-bulk-bar .resource-card-btn {
    height: 26px;
    padding-inline: 7px;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: var(--app-hover-bg);
    color: var(--app-text-secondary);
  }

  .resource-bulk-bar .resource-card-btn.primary:not(:disabled) {
    color: var(--app-accent);
  }

  .resource-bulk-bar .resource-card-btn:not(:disabled):hover {
    background: var(--app-active-bg);
    color: var(--app-text);
  }

  .resource-bulk-bar .resource-card-btn:disabled {
    color: var(--app-text-disabled);
    opacity: 1;
  }

  .resource-more-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding-top: 2px;
  }

`;

export default PanelShell;
