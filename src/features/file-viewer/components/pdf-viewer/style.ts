import styled from 'styled-components';
import { interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { viewerScrollUnderTabs } from '@/components/ui/workspace-scroll-fade';

export const PdfViewerWrapper = styled.div`
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--workspace-canvas, var(--semi-color-bg-0));

  .viewer-stage {
    flex: 1;
    min-height: 0;
    overflow: auto;
    position: relative;
    background: var(--workspace-canvas, #252a31);
    padding: 0 14px 22px;
    ${viewerScrollUnderTabs(0, 6)}
  }

  .viewer-stage::-webkit-scrollbar {
    width: 10px;
    height: 10px;
  }

  .viewer-stage::-webkit-scrollbar-track {
    background: color-mix(in srgb, var(--workspace-ink, #fff) 8%, transparent);
    border-radius: 999px;
  }

  .viewer-stage::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--workspace-ink, #fff) 36%, transparent);
    border-radius: 999px;
    border: 2px solid transparent;
    background-clip: padding-box;
  }

  .viewer-stage::-webkit-scrollbar-thumb:hover {
    background: color-mix(in srgb, var(--workspace-ink, #fff) 50%, transparent);
    background-clip: padding-box;
  }

  .pages-column {
    /* Keep page offsets relative to the visible reading area for jumps and resume. */
    position: relative;
    padding-top: 6px;
    margin: 0 auto;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
  }

  .virtual-spacer {
    width: 1px;
    min-height: 1px;
    pointer-events: none;
  }

  .page-shell {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
  }

  .page-frame {
    position: relative;
    border-radius: 8px;
    overflow: hidden;
    background: #fff;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
  }

  .pdf-canvas {
    display: block;
    background: #fff;
  }

  .page-caption {
    font-size: 12px;
    color: color-mix(in srgb, var(--workspace-ink, #fff) 78%, transparent);
    letter-spacing: 0.01em;
  }

  .page-error {
    width: 480px;
    max-width: calc(100vw - 120px);
    height: 240px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--semi-color-danger);
    font-size: 13px;
    background: #fff;
  }

  .state-error {
    min-height: 220px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    color: var(--semi-color-danger);
  }

  container-type: inline-size;

  .viewer-footer {
    height: 46px;
    flex-shrink: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(92px, 1fr);
    align-items: center;
    gap: 10px;
    padding: 0 12px;
    border-top: 1px solid var(--semi-color-border);
    background: var(--workspace-canvas, var(--semi-color-bg-1));
  }

  .footer-title-group {
    user-select: none;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .title-badge {
    flex-shrink: 0;
    font-size: 11px;
    line-height: 1;
    padding: 4px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--semi-color-danger) 15%, transparent);
    color: var(--semi-color-danger);
    border: 1px solid color-mix(in srgb, var(--semi-color-danger) 34%, transparent);
    font-weight: 600;
    letter-spacing: 0.03em;
  }

  .title {
    min-width: 0;
    font-size: 13px;
    color: var(--semi-color-text-0);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .footer-controls {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    justify-self: center;
  }

  .footer-group, .footer-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }

  .footer-actions {
    gap: 4px;
    justify-self: end;
  }

  @container (max-width: 520px) {
    .viewer-footer {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      padding-inline: 6px;
      overflow-x: auto;
    }
    .footer-title-group { display: none; }
    .footer-controls, .footer-actions { gap: 2px; }
  }
  @container (max-width: 365px) {
    .footer-controls .zoom-text { display: none; }
  }

  && .footer-icon-button {
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    color: var(--app-text-secondary);
    background: transparent;
    text-decoration: none;
    cursor: pointer;
    ${interactiveItemStyles}

    &:not(:disabled):hover, &:not(:disabled):focus-visible {
      color: var(--app-text);
    }
  }

  .zoom-text {
    min-width: 42px;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: var(--app-text-secondary);
    text-align: center;
  }

  .page-jump {
    display: grid;
  }

  .page-position {
    grid-area: 1 / 1;
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 28px;
    margin: 0;
    padding: 0 8px;
    border: 0;
    border-radius: var(--app-radius-medium);
    font: inherit;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    color: var(--app-text);
  }

  button.page-position {
    background: transparent;
    cursor: pointer;
    ${interactiveItemStyles}

    &[aria-expanded='true'] {
      visibility: hidden;
    }
  }

  .page-editor {
    background: var(--app-bg-input);
    box-shadow: inset 0 0 0 1px var(--app-focus-border);

    &:has(input:invalid) {
      box-shadow: inset 0 0 0 1px var(--app-danger-text);
    }
  }

  .page-current {
    box-sizing: content-box;
    text-align: right;
  }

  .page-editor input {
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    font: inherit;
    font-variant-numeric: inherit;
    color: inherit;
    background: transparent;
  }

  .page-total {
    color: var(--app-text-secondary);
  }
`;
