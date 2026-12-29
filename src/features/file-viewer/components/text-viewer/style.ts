import styled, { createGlobalStyle } from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { viewerScrollUnderTabs } from '@/components/ui/workspace-scroll-fade';
import { interactiveItemStyles } from '@/components/ui/theme-foundation-styles';

export const TextViewerSaveAsModalStyle = createGlobalStyle`
  .text-viewer-save-as-modal {
    width: min(380px, calc(100vw - 32px)) !important;
  }

  .text-viewer-save-as-modal .semi-modal-content {
    overflow: hidden;
    padding: 0 !important;
    border: 1px solid var(--app-border-strong);
    border-radius: var(--app-radius-medium);
    background: var(--app-bg-elevated);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28), var(--app-shadow);
  }

  .text-viewer-save-as-modal .semi-modal-header {
    margin: 0;
    padding: 14px 16px 8px !important;
  }

  .text-viewer-save-as-modal .semi-modal-title {
    font-size: 14px;
    line-height: 1.35;
    font-weight: 700;
  }

  .text-viewer-save-as-modal .semi-modal-close {
    top: 13px;
    right: 14px;
    color: var(--app-text-muted);
  }

  .text-viewer-save-as-modal .semi-modal-close:hover {
    color: var(--app-text);
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  .text-viewer-save-as-modal .semi-modal-body {
    padding: 2px 16px 16px !important;
  }

  .text-viewer-save-as-modal .semi-modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin: 0;
    padding: 0 16px 16px !important;
  }

  .text-viewer-save-as-modal .semi-modal-footer .semi-button {
    height: 28px;
    min-width: 56px;
    margin: 0;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
  }
`;

export const TextViewerSaveAsContent = styled.label`
  display: flex;
  flex-direction: column;
  gap: 6px;

  .save-as-label {
    color: var(--app-text-muted);
    font-size: 12px;
  }

  .semi-input-wrapper {
    min-height: 30px;
    height: 30px;
    border-radius: 6px;
    border-color: var(--app-border-strong);
    background: var(--semi-color-bg-1);
  }

  .semi-input {
    font-size: 12px;
  }
`;

export const TextViewerWrapper = styled.div`
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--workspace-canvas, var(--app-editor-bg, var(--semi-color-bg-0)));

  /* The editor and its surrounding controls share the editor's opaque surface. */
  &:has(> .editor-stage:not([aria-busy])) {
    --workspace-canvas: initial;
  }

  .draft-recovery-bar {
    flex: 0 0 auto;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--app-border);
    background: inherit;
    color: var(--app-text);
    font-size: 12px;
    line-height: 1.5;
  }

  .draft-recovery-copy {
    flex: 1 1 260px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .draft-recovery-copy span {
    color: var(--app-text-secondary);
  }

  .draft-recovery-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .draft-recovery-actions .semi-button {
    height: 28px;
    padding: 0 8px;
    font-size: 12px;
    border-radius: var(--app-radius-medium);
  }

  .editor-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .markdown-stage {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 24px 32px 40px;
    color: var(--app-text);
    line-height: 1.7;
    font-size: 15px;
    ${workspaceScrollbarStyles}
    &:first-child { ${viewerScrollUnderTabs(24)} }
    h1, h2, h3, h4, h5, h6 { margin: 1.2em 0 .5em; line-height: 1.3; }
    h1 { font-size: 26px; } h2 { font-size: 22px; } h3 { font-size: 18px; }
    p { margin: .75em 0; }
    ul, ol { padding-left: 28px; }
    blockquote { margin: 1em 0; padding: 4px 16px; border-left: 3px solid var(--app-accent); color: var(--app-text-secondary); }
    code { padding: 2px 5px; border-radius: 4px; background: var(--app-bg-elevated); font-family: 'JetBrains Mono', monospace; font-size: 13px; }
    pre {
      padding: 14px 16px;
      overflow: auto;
      border: 1px solid var(--app-border);
      border-radius: 6px;
      background: var(--app-bg-elevated);
      ${workspaceScrollbarStyles}
    }
    pre code { padding: 0; background: transparent; }
    table { width: 100%; border-collapse: collapse; } th, td { padding: 7px 10px; border: 1px solid var(--app-border); text-align: left; }
    img { max-width: 100%; height: auto; border-radius: var(--app-radius-small); }
    a { color: var(--app-accent); }
    hr { border: 0; border-top: 1px solid var(--app-border); }
  }

  .editor-stage > div {
    flex: 1;
    min-height: 0;
  }

  .editor-stage .cm-editor {
    height: 100%;
    font-family: 'JetBrains Mono', monospace;
    font-size: 15px;
    line-height: 1.65;
  }

  .editor-stage .cm-editor .cm-scroller {
    overflow: auto !important;
    scrollbar-width: thin;
    scrollbar-color: var(--app-scrollbar-thumb) var(--app-scrollbar-track);
  }

  /* CodeMirror aligns the gutter rows to the document padding. Keep the
     scroller flush so the gutter border spans the full editor height. */
  .editor-stage .cm-editor .cm-content {
    padding-block: 16px;
  }

  /* Draft warnings and CodeMirror's top panels keep their own row above the document. */
  .editor-stage:first-child .cm-editor:not(:has(> .cm-panels-top)) > .cm-scroller {
    flex-grow: 1;
    ${viewerScrollUnderTabs(0)}
  }

  .editor-stage .cm-editor .cm-scroller::-webkit-scrollbar {
    width: 8px;
    height: 8px;
  }

  .editor-stage .cm-editor .cm-scroller::-webkit-scrollbar-track,
  .editor-stage .cm-editor .cm-scroller::-webkit-scrollbar-corner {
    background: var(--app-scrollbar-track);
  }

  .editor-stage .cm-editor .cm-scroller::-webkit-scrollbar-thumb {
    min-width: 28px;
    min-height: 28px;
    border: 2px solid transparent;
    border-radius: 999px;
    background: var(--app-scrollbar-thumb);
    background-clip: padding-box;
  }

  .editor-stage .cm-editor .cm-scroller::-webkit-scrollbar-thumb:hover {
    background: var(--app-scrollbar-thumb-hover);
    background-clip: padding-box;
  }

  .editor-stage .cm-editor .cm-gutters {
    color: var(--app-editor-gutter, var(--semi-color-text-2));
    border-right: 1px solid var(--app-border, var(--semi-color-border));
    background: var(--app-editor-bg, var(--semi-color-bg-1));
    transition: none;
  }

  /* CodeMirror reuses lines and gutter cells independently. Skip the global
     background fade both when a row gains the cursor and when it loses it. */
  .editor-stage .cm-editor :is(.cm-line, .cm-gutterElement) {
    transition: none;
  }

  .editor-stage .cm-editor .cm-lineNumbers .cm-gutterElement {
    /* CodeMirror's spacer tracks the digit count of the entire document. */
    min-inline-size: calc(2ch + 8px);
    padding-inline: 5px 3px;
    text-align: right;
  }

  .editor-stage .cm-editor .cm-foldGutter {
    inline-size: 22px;
  }

  .editor-stage .cm-editor .text-viewer-fold-marker {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    inline-size: 100%;
    block-size: 1lh;
    padding: 0;
    vertical-align: top;
  }

  .editor-stage .cm-editor .text-viewer-fold-marker svg {
    display: block;
    width: 10px;
    height: 10px;
  }

  .editor-stage .cm-editor .text-viewer-fold-marker[data-open='true'] svg {
    transform: rotate(90deg);
  }

  .editor-stage .cm-editor.cm-focused {
    outline: none;
  }

  .state-error {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 16px;
    color: var(--semi-color-danger);
  }

  .viewer-footer {
    container-type: inline-size;
    min-height: 36px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-top: 1px solid var(--semi-color-border);
    background: var(--workspace-canvas, var(--semi-color-bg-1));
  }

  .footer-title-group {
    user-select: none;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
  }

  .title-badge {
    flex-shrink: 0;
    font-size: 11px;
    line-height: 1;
    padding: 4px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--semi-color-primary) 15%, transparent);
    color: var(--semi-color-primary);
    border: 1px solid color-mix(in srgb, var(--semi-color-primary) 34%, transparent);
    font-weight: 600;
    letter-spacing: 0;
  }

  .title {
    min-width: 0;
    font-size: 13px;
    color: var(--semi-color-text-0);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dirty-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: var(--semi-color-warning);
  }

  .footer-controls {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  @container (max-width: 660px) {
    [data-csv-modes] ~ .footer-controls { display: none; }
  }
  @container (max-width: 535px) {
    .footer-controls .status-item:not(.cursor-position, .indent-toggle) { display: none; }
  }
  @container (max-width: 380px) {
    .footer-controls .cursor-position, .footer-title-group .title-badge { display: none; }
  }
  @container (max-width: 420px) {
    [data-csv-modes] ~ .footer-title-group .title-badge { display: none; }
  }

  .status-item {
    min-width: 0;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0 5px;
    font-size: 12px;
    color: var(--semi-color-text-2);
    user-select: none;
    font-variant-numeric: tabular-nums;
  }

  .cursor-position {
    min-width: 42px;
  }

  .indent-toggle {
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    font-family: inherit;
    cursor: pointer;
    ${interactiveItemStyles}
  }

  .footer-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
  }

  .markdown-mode-toggle { width: 28px; height: 28px; margin-right: 8px; padding: 0; color: var(--app-text-muted); }
  .markdown-mode-toggle:hover { color: var(--app-text); }
  .markdown-mode-toggle.is-rendered { color: var(--app-accent); }
  .markdown-mode-toggle.is-source { color: var(--app-text-secondary); }
  .markdown-mode-toggle svg { display: block; width: 16px; height: 16px; }

  .icon-action-btn {
    width: 28px;
    height: 28px;
    min-width: 28px;
    min-height: 28px;
    border: 0;
    border-radius: var(--app-radius-medium);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    color: var(--app-text-muted);
    background: transparent;
    box-shadow: none;
    transition: color 120ms ease, background-color 120ms ease;
  }

  .icon-action-btn .semi-icon,
  .icon-action-btn svg,
  .icon-action-btn .semi-button-content {
    width: 16px;
    height: 16px;
  }

  .icon-action-btn:not(.semi-button-disabled):hover,
  .icon-action-btn:not(.semi-button-disabled):focus-visible {
    color: var(--app-text);
    background: color-mix(in srgb, var(--app-text) 9%, transparent);
    box-shadow: none;
  }

  .icon-action-btn.semi-button-disabled {
    background: transparent;
  }
`;
