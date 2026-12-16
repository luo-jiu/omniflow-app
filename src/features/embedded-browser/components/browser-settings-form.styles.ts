import styled from 'styled-components'
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar'

export const BrowserSettingsForm = styled.div`
  container: browser-settings-form / inline-size;
  width: 100%;
  min-width: 0;
  color: var(--app-text);

  .settings-toolbar, .settings-title-group, .settings-actions, .settings-section-heading {
    display: flex;
    align-items: center;
  }
  .settings-toolbar, .settings-section-heading {
    justify-content: space-between;
    gap: 12px;
  }
  .settings-toolbar, .settings-actions { flex-wrap: wrap; }
  .settings-toolbar {
    position: sticky;
    top: 0;
    z-index: 2;
    padding-block: 6px 9px;
    border-bottom: 1px solid var(--app-border);
    background: var(--app-bg);
  }
  .settings-title-group { gap: 9px; min-width: 0; }
  .settings-title-group > button { flex: none; }
  .settings-actions { gap: 6px; }
  .settings-actions .semi-button, .settings-section-heading .semi-button {
    min-height: 30px;
    height: auto;
    padding-inline: 11px;
    font-size: 13px;
  }
  .settings-title-group > button, .settings-icon-action {
    display: inline-grid;
    place-items: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: var(--app-text-muted);
    cursor: pointer;
  }
  .settings-title-group > button:hover, .settings-icon-action:hover { background: var(--semi-color-fill-0); color: var(--app-text); }
  .settings-title-group > button:focus-visible, .settings-icon-action:focus-visible {
    outline: 2px solid var(--semi-color-primary);
    outline-offset: 1px;
  }
  .settings-title-group > button:disabled { opacity: .45; cursor: default; }
  .settings-title-group > button .semi-icon svg { width: 17px; height: 17px; }
  h1, h2, p { margin: 0; }
  h1 { font-size: 21px; line-height: 1.3; font-weight: 650; }
  h2 { font-size: 15px; line-height: 1.45; font-weight: 650; }
  .settings-count, .settings-help, .settings-intro {
    color: var(--app-text-secondary);
    font-size: 12px;
    line-height: 1.5;
    overflow-wrap: anywhere;
  }
  .settings-intro { margin-top: 8px; font-size: 13px; }
  .settings-count { display: inline-block; margin-inline-end: 8px; padding-inline-end: 8px; border-inline-end: 1px solid var(--app-border); }
  .settings-reset-warning { flex-basis: 100%; color: var(--semi-color-danger); font-size: 12px; line-height: 1.5; }
  .settings-sections { margin-top: 20px; }
  .settings-section { min-width: 0; padding-block: 17px; border-top: 1px solid var(--app-border); }
  .settings-section-heading { align-items: flex-start; }
  .settings-section-heading > :first-child { min-width: 0; }
  .settings-section-heading > :not(:first-child) { flex: none; }
  h2 + .settings-help { margin-top: 2px; }
  .settings-label { color: var(--app-text); font-weight: 500; font-size: 13px; line-height: 1.45; }
  .memory-saver-site {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    align-items: center;
    overflow-wrap: anywhere;
  }
  .memory-saver-site input { min-width: 0; }
  .transfer-buffer-mode {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    max-width: 100%;
    font-variant-numeric: tabular-nums;
  }
  .transfer-buffer-range {
    max-width: 300px;
    margin-inline-start: auto;
  }
  .settings-body { margin-top: 12px; }
  .settings-load-state {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
    min-height: 110px;
    font-size: 13px;
    color: var(--app-text-muted);
  }
  .semi-input-wrapper, .semi-input-textarea-wrapper { min-width: 0; }
  .semi-input, .semi-input-textarea { font-size: 13px; }
  textarea { ${workspaceScrollbarStyles} }
  @container browser-settings-form (max-width: 520px) {
    .memory-saver-mode { flex-direction: column; }
    .transfer-buffer-range { margin-inline-start: 0; }
    .settings-toolbar { align-items: flex-start; gap: 8px; }
    .settings-title-group { gap: 6px; }
    .settings-sections { margin-top: 14px; }
    .settings-section { padding-block: 14px; }
  }
`
