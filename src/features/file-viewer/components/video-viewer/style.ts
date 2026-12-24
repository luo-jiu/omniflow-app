import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { AUDIO_DOCK_RADIUS } from '@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress-geometry';
import {
  focusVisibleStyles,
  surfaceStyles,
  textToneStyles,
} from '@/components/ui/theme-foundation-styles';

export const VideoViewerWrapper = styled.div`
  --video-font-caption: 10px;
  --video-font-body: 11px;
  --video-font-control: 12px;
  --video-font-title: 14px;

  width: 100%;
  height: 100%;
  background: var(--workspace-canvas, var(--semi-color-bg-0));
  color: var(--semi-color-text-0);
  overflow: hidden;

  .viewer-layout {
    width: 100%;
    height: 100%;
    display: flex;
    min-width: 0;
    min-height: 0;
    position: relative;
    border-top: 6px solid transparent;
    overflow: clip;
  }

  .viewer-main {
    flex: 1;
    min-height: 0;
    display: flex;
    overflow: hidden;
    flex-direction: column;
    min-width: 0;
    transition: padding-right 0.24s ease;
  }

  .viewer-main.console-open {
    padding-right: 260px;
  }

  .subtitle-file-input {
    display: none;
  }

  .video-stage {
    flex: 1;
    min-height: 0;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }

  .video-shell {
    --video-canvas: var(--workspace-canvas, #000);
    container: video-stage / inline-size;
    width: 100%;
    height: 100%;
    border-radius: 0;
    border: 0;
    overflow: hidden;
    position: relative;
    background: var(--video-canvas);
    box-shadow: none;
  }

  .video-shell:fullscreen {
    --video-canvas: #000;
  }

  .video-shell:fullscreen::backdrop {
    background: transparent;
  }

  .video-shell.controls-hidden {
    cursor: none;
  }

  .subtitle-overlay {
    position: absolute;
    left: 50%;
    transform: translateX(-50%);
    width: min(90%, 1120px);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    pointer-events: none;
    z-index: 2;
  }

  .subtitle-line {
    display: inline-flex;
    justify-content: center;
    max-width: 100%;
    padding: 6px 14px;
    border-radius: 10px;
    background: rgba(0, 0, 0, 0.52);
    color: #fff;
    font-weight: 700;
    line-height: 1.5;
    text-align: center;
    text-shadow: 0 2px 10px rgba(0, 0, 0, 0.65);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.22);
    word-break: break-word;
  }

  .video-element-host {
    width: 100%;
    height: 100%;
    display: flex;
  }

  .video-element-host.detached {
    opacity: 0;
    pointer-events: none;
  }

  .video-element {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .video-detached-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: radial-gradient(circle at 50% 35%, rgba(64, 76, 96, 0.34), rgba(0, 0, 0, 0.96) 62%);
    color: #fff;
    z-index: 2;
  }

  .video-detached-poster {
    position: absolute;
    inset: 0;
    background-size: cover;
    background-position: center;
    opacity: 0.32;
    filter: blur(18px) saturate(1.05);
    transform: scale(1.08);
  }

  .video-detached-card {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    max-width: min(360px, 78%);
    padding: 20px 22px;
    border: 1px solid rgba(255, 255, 255, 0.18);
    border-radius: 12px;
    background: rgba(14, 16, 20, 0.72);
    box-shadow: 0 20px 46px rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(18px);
    text-align: center;
  }

  .video-detached-title {
    font-size: 15px;
    font-weight: 750;
    line-height: 1.35;
  }

  .video-detached-desc {
    color: rgba(255, 255, 255, 0.72);
    font-size: var(--video-font-control);
    line-height: 1.45;
  }

  .buffering-overlay {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    background: linear-gradient(180deg, rgba(0, 0, 0, 0.1), rgba(0, 0, 0, 0.45));
    pointer-events: none;
  }

  .buffering-overlay[role='alert'] {
    background: rgb(0 0 0 / 64%);
    color: #fff;
    padding: 16px;
    text-align: center;
  }

  .buffering-overlay .semi-spin-wrapper,
  .buffering-overlay .semi-spin-children {
    min-width: max-content;
  }

  .buffering-overlay .semi-spin-tip {
    white-space: nowrap;
  }

  .console-panel {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 260px;
    border-left: 1px solid var(--app-border);
    ${surfaceStyles('app')}
    ${textToneStyles('primary')}
    display: flex;
    flex-direction: column;
    min-height: 0;
    transition: transform 0.24s ease, opacity 0.24s ease;
    z-index: 3;
    box-shadow: -10px 0 28px rgba(0, 0, 0, 0.14);
  }

  .console-panel.closed {
    transform: translateX(100%);
    opacity: 0;
    pointer-events: none;
  }

  .console-body, .playlist-panel-list {
    ${workspaceScrollbarStyles}
  }

  .console-body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 14px 12px;
  }

  .subtitle-settings {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .subtitle-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .subtitle-heading h2 {
    margin: 0;
    font-size: var(--video-font-title);
    line-height: 1.5;
  }

  .subtitle-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .subtitle-actions .semi-button {
    ${focusVisibleStyles}
    min-height: 28px;
    border-radius: var(--app-radius-medium);
    padding: 0 8px;
    font-size: var(--video-font-control);
  }

  .subtitle-error {
    color: var(--app-danger-text);
    font-size: var(--video-font-control);
    overflow-wrap: anywhere;
  }

  .subtitle-adjustments {
    display: grid;
    grid-template-columns: auto minmax(32px, 112px) auto;
    align-items: center;
    gap: 2px 8px;
    font-size: var(--video-font-control);
    ${textToneStyles('secondary')}
  }

  .subtitle-adjustments label {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
  }

  .subtitle-value {
    ${textToneStyles('primary')}
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .subtitle-preview {
    /* Match the overlay's dark viewing surface, including in light themes. */
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 136px;
    padding: 8px 12px 14px;
    border-radius: var(--app-radius-medium);
    background: #232427;
    color: #fff;
  }

  .subtitle-cue-count {
    align-self: flex-end;
    font-variant-numeric: tabular-nums;
    font-size: var(--video-font-body);
    color: #c5c6c9;
  }

  .subtitle-preview-lines {
    font-size: 14px;
    line-height: 1.65;
    white-space: pre-line;
    overflow-wrap: anywhere;
  }

  .controls-panel {
    position: absolute;
    left: 50%;
    right: auto;
    bottom: 20px;
    width: min(900px, calc(100% - 32px));
    box-sizing: border-box;
    z-index: 6;
    padding: 12px 16px 10px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: ${AUDIO_DOCK_RADIUS}px;
    background: rgba(18, 20, 24, 0.82);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
    backdrop-filter: blur(16px);
    opacity: 0;
    transform: translate(-50%, 12px);
    visibility: hidden;
    pointer-events: none;
    transition:
      opacity 0.18s ease,
      transform 0.18s ease,
      visibility 0s linear 0.18s;
  }

  .controls-panel.visible {
    opacity: 1;
    transform: translate(-50%, 0);
    visibility: inherit;
    pointer-events: auto;
    transition-delay: 0s;
  }

  .audio-dock-progress {
    position: absolute;
    inset: -1px;
    z-index: 2;
    visibility: hidden;
    pointer-events: none;
  }

  .audio-dock-progress[data-visible='true'] {
    visibility: inherit;
  }

  .audio-dock-progress-svg {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }

  .audio-dock-progress-track {
    stroke: rgba(255, 255, 255, 0.22);
  }

  .controls-panel[data-meteor-active='true'] .audio-dock-progress-fill {
    opacity: 0;
  }

  .audio-dock-meteor {
    position: absolute;
    inset: -1px;
    width: calc(100% + 2px);
    height: calc(100% + 2px);
    overflow: visible;
    pointer-events: none;
    z-index: 3;
  }

  .audio-dock-meteor-light {
    transition: color 260ms linear;
    filter: drop-shadow(0 0 3px currentColor);
  }

  .audio-dock-progress-keyboard {
    position: absolute;
    top: -6px;
    left: ${AUDIO_DOCK_RADIUS}px;
    width: calc(100% - ${AUDIO_DOCK_RADIUS * 2}px);
    height: 14px;
    margin: 0;
    opacity: 0;
    pointer-events: none;
  }

  .audio-dock-progress-keyboard:focus-visible + .audio-dock-progress-svg .audio-dock-progress-track {
    stroke: var(--app-accent);
    stroke-width: 5px;
  }

  .audio-dock-progress-hit {
    cursor: pointer;
    touch-action: none;
  }

  .timeline-progress {
    position: relative;
    width: 100%;
    height: 16px;
  }

  .timeline-progress input {
    position: absolute;
    inset: 0;
    z-index: 1;
    width: 100%;
    height: 100%;
    margin: 0;
    appearance: none;
    background: transparent;
    opacity: 0;
    cursor: pointer;
  }

  .timeline-progress input::-webkit-slider-runnable-track {
    height: 16px;
    background: transparent;
  }

  .timeline-progress input::-webkit-slider-thumb {
    width: 1px;
    height: 16px;
    appearance: none;
    border: 0;
    background: transparent;
  }

  .timeline-progress input::-moz-range-track {
    height: 16px;
    border: 0;
    background: transparent;
  }

  .timeline-progress input::-moz-range-thumb {
    width: 1px;
    height: 16px;
    border: 0;
    background: transparent;
  }

  .timeline-progress input:disabled {
    cursor: default;
  }

  .timeline-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    top: 6px;
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
    pointer-events: none;
    transition: box-shadow 0.14s ease;
  }

  .timeline-progress input:focus-visible + .timeline-progress-track {
    box-shadow: 0 0 0 2px rgba(98, 168, 245, 0.34);
  }

  .timeline-progress-track > span {
    display: block;
    height: 100%;
    border-radius: 0 999px 999px 0;
    background: linear-gradient(90deg, #315f9f 0%, #62a8f5 100%);
  }

  .controls-row {
    position: relative;
    margin-top: 9px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    grid-template-areas: 'left center right';
    align-items: center;
    gap: 10px;
  }

  .left-controls,
  .center-controls,
  .right-controls {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .left-controls {
    grid-area: left;
  }

  .center-controls {
    grid-area: center;
    justify-self: center;
  }

  .right-controls {
    grid-area: right;
    justify-content: flex-end;
    flex-wrap: wrap;
  }

  .controls-row .semi-button {
    flex-shrink: 0;
    font-size: var(--video-font-control);
    border-radius: var(--app-radius-medium);
    color: rgba(255, 255, 255, 0.84);
    background: transparent;
  }

  .controls-row .semi-button:where(:not(.media-transport-button)) {
    min-width: 32px;
    min-height: 30px;
    height: 32px;
    padding: 0 8px;
  }

  .controls-row .semi-button:hover:not(:disabled),
  .controls-row .semi-button:focus-visible:not(:disabled) {
    color: #fff;
    background: rgba(255, 255, 255, 0.12);
  }

  .controls-row .semi-button:focus-visible {
    outline: 2px solid var(--semi-color-primary);
    outline-offset: 2px;
  }

  .controls-row .video-icon-button {
    width: 32px;
    padding: 0;
  }

  .controls-row .media-transport-button:active:not(:disabled) {
    background: rgba(255, 255, 255, 0.18);
  }

  .controls-row .rate-control-button {
    width: auto;
    min-width: 42px;
    padding: 0 7px;
  }

  .controls-row .semi-button-content {
    display: inline-flex;
    align-items: center;
    line-height: 1;
  }

  .controls-row .semi-button-content-right {
    line-height: 1;
  }

  .controls-row .semi-button-content-wrapper {
    display: inline-flex;
    align-items: center;
  }

  .control-popover-box {
    position: relative;
    display: flex;
    align-items: center;
  }

  .time-text {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: var(--video-font-body);
    color: rgba(255, 255, 255, 0.86);
    min-width: 92px;
    display: inline-flex;
    align-items: center;
    line-height: 1;
    white-space: nowrap;
  }

  .floating-control-panel {
    position: absolute;
    bottom: calc(100% + 7px);
    left: 50%;
    transform: translateX(-50%);
    border-radius: 10px;
    background: rgba(18, 20, 24, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.08);
    backdrop-filter: blur(16px);
    box-shadow: 0 12px 26px rgba(0, 0, 0, 0.26);
    padding: 9px 8px;
    z-index: 8;
  }

  .volume-panel {
    /* The popover stays dark even when the workspace uses a dark accent on light surfaces. */
    --adjustment-fill: color-mix(in srgb, var(--app-accent) 65%, white);
    --adjustment-track: rgba(255, 255, 255, 0.24);
    width: 54px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .volume-readout {
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: rgba(255, 255, 255, 0.92);
    padding: 2px 4px;
    font: inherit;
    font-size: var(--video-font-control);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    ${focusVisibleStyles}
  }

  .rate-panel {
    min-width: 66px;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .playlist-control-box {
    position: static;
  }

  .playlist-panel {
    right: 0;
    left: auto;
    width: min(360px, 100%);
    box-sizing: border-box;
    max-height: 320px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    transform: none;
  }

  .playlist-panel-header {
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 2px 2px;
  }

  .playlist-panel-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--video-font-control);
    line-height: 1.2;
    font-weight: 700;
    color: rgba(255, 255, 255, 0.92);
  }

  .playlist-panel-count {
    flex-shrink: 0;
    font-size: 10px;
    line-height: 1;
    color: rgba(255, 255, 255, 0.58);
  }

  .playlist-panel-list {
    min-height: 0;
    max-height: 260px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-right: 2px;
  }

  .playlist-panel-item {
    width: 100%;
    min-width: 0;
    min-height: 32px;
    display: grid;
    grid-template-columns: 22px minmax(0, 1fr) auto;
    align-items: center;
    gap: 7px;
    border: 1px solid transparent;
    border-radius: 7px;
    padding: 5px 7px;
    background: transparent;
    color: rgba(255, 255, 255, 0.86);
    cursor: pointer;
    text-align: left;
  }

  .playlist-panel-item:hover {
    background: rgba(255, 255, 255, 0.08);
  }

  .playlist-panel-item.active {
    border-color: color-mix(in srgb, var(--semi-color-primary) 42%, transparent);
    background: color-mix(in srgb, var(--semi-color-primary) 24%, transparent);
    color: #fff;
  }

  .playlist-panel-index {
    width: 22px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.08);
    font-size: 10px;
    line-height: 1;
    font-weight: 700;
  }

  .playlist-panel-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--video-font-body);
    line-height: 1.2;
    font-weight: 600;
  }

  .playlist-panel-duration {
    flex-shrink: 0;
    font-size: 10px;
    line-height: 1;
    color: rgba(255, 255, 255, 0.58);
  }

  .playlist-panel-load-more {
    width: 100%;
    min-height: 30px;
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 7px;
    background: rgba(255, 255, 255, 0.06);
    color: rgba(255, 255, 255, 0.78);
    font-size: var(--video-font-body);
    font-weight: 600;
    cursor: pointer;
  }

  .playlist-panel-load-more:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.1);
    color: #fff;
  }

  .playlist-panel-load-more:disabled {
    cursor: default;
    opacity: 0.62;
  }

  .floating-action-chip {
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: rgba(255, 255, 255, 0.92);
    padding: 6px 10px;
    font-size: var(--video-font-body);
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    white-space: nowrap;
  }

  .floating-action-chip.active {
    background: var(--semi-color-primary);
    border-color: transparent;
    color: var(--app-accent-foreground);
  }

  .floating-action-chip:hover {
    border-color: rgba(255, 255, 255, 0.22);
  }

  @media (max-width: 1200px) {
    .viewer-main.console-open {
      padding-right: 240px;
    }

    .console-panel {
      width: 240px;
    }
  }

  @media (max-width: 900px) {
    .viewer-main.console-open {
      padding-right: 220px;
    }

    .console-panel {
      width: 220px;
    }
  }

  @container video-stage (max-width: 700px) {
    .controls-row {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas:
        'center center'
        'left right';
      gap: 7px 10px;
    }
  }

  @container video-stage (max-width: 480px) {
    .controls-row {
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: 'center' 'left' 'right';
    }

    .left-controls,
    .right-controls {
      justify-content: center;
    }
  }
`;
