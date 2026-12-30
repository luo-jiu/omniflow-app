import styled from 'styled-components';
import { floatingAudioDockButtonStyles, floatingViewerDockSurfaceStyles } from '@/components/ui/floating-viewer-dock-styles';
import { stripedListFillerStyles, stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { fileListHeaderFade, scrollUnderFileListHeader } from '@/components/ui/workspace-scroll-fade';
import { AUDIO_DOCK_RADIUS } from '@/features/audio-viewer/components/unified-audio-viewer/audio-dock-progress-geometry';
import { fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';

export const AsmrCoverPickerList = styled.div`
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 6px;
  ${workspaceScrollbarStyles}
`;

export const AsmrViewerWrapper = styled.div`
  width: 100%;
  height: 100%;
  min-height: 0;
  position: relative;
  container: asmr-viewer / inline-size;
  --audio-dock-width: min(900px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  color: var(--semi-color-text-0);
  background: var(--workspace-canvas, var(--app-bg));
  overflow: hidden;

  .top-section {
    flex: 0 0 auto;
    min-height: 0;
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 6px 8px 8px 6px;
    box-shadow: inset 0 -0.5px 0 var(--app-border);
  }

  .cover-panel {
    flex: 0 0 auto;
    width: clamp(240px, 38%, 420px);
    aspect-ratio: 4 / 3;
    height: auto;
    max-height: none;
    align-self: flex-start;
    border-radius: var(--app-radius-small);
    border: 1px solid var(--semi-color-border);
    background: var(--semi-color-fill-0);
    overflow: hidden;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .cover-image {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
    user-select: none;
    pointer-events: none;
  }

  .cover-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-size: 11px;
    color: var(--semi-color-text-2);
  }

  .meta-panel {
    flex: 1;
    min-width: 0;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 3px 3px 0;
  }

  .meta-tools {
    position: absolute;
    top: 3px;
    right: 0;
    z-index: 2;
  }

  .meta-tools .semi-button {
    min-height: 28px;
    padding: 0 8px;
    border-radius: 6px;
  }

  .meta-tools .semi-button-icon {
    font-size: 14px;
  }

  .title-row {
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding-right: 44px;
  }

  .title {
    min-width: 0;
    flex: 1;
    margin: 0;
    font-size: 14px;
    line-height: 1.32;
    font-weight: 700;
    white-space: normal;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .subtitle {
    margin: 0;
    color: var(--semi-color-text-2);
    font-size: 11px;
    line-height: 1.45;
    font-weight: 500;
    min-height: 15px;
  }

  .work-activity {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    font-size: 13px;
    line-height: 19px;
    font-variant-numeric: tabular-nums;
  }

  .work-resume {
    padding: 3px 0;
    border: 0;
    max-width: 100%;
    text-align: left;
    background: transparent;
    color: var(--app-accent);
    cursor: pointer;
    font: inherit;
    font-weight: 600;
  }

  .work-resume:hover { text-decoration: underline; }
  .work-resume:focus-visible { outline: 2px solid var(--app-accent); }

  .resume-track, .work-details {
    max-width: 100%;
    font-size: 12px;
    line-height: 18px;
    color: var(--app-text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .bottom-section {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .path-strip {
    ${fileListHeaderFade}
    height: 32px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    margin-inline: 10px;
    padding-inline: 10px;
  }

  .path-breadcrumb {
    min-width: 0;
    flex: 1;
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .crumb-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 3px 0;
    font-size: 12px;
    font-weight: 500;
    line-height: 18px;
  }

  .crumb-btn {
    border: 0;
    background: transparent;
    color: var(--app-text-secondary);
    cursor: pointer;
  }

  .crumb-btn:disabled {
    cursor: default;
  }

  .crumb-btn:not(:disabled):hover {
    color: var(--app-text);
  }

  .crumb-btn:focus-visible {
    outline-offset: -1px;
  }

  .crumb-current {
    flex-shrink: 0;
    max-width: 60%;
    color: var(--app-text);
    font-weight: 600;
  }

  .crumb-current:only-child {
    max-width: 100%;
  }

  .crumb-sep {
    flex: none;
    display: flex;
    color: var(--app-text-muted);
  }

  .crumb-sep .app-outline-icon,
  .crumb-sep .app-outline-icon svg {
    width: 10px;
    height: 10px;
  }

  .list-shell {
    ${stripedListStyles}
    --striped-list-row-height: 34px;
    --striped-list-end-padding: 6px;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: auto;
    padding: 4px 10px var(--striped-list-end-padding);
    ${workspaceScrollbarStyles}
    ${scrollUnderFileListHeader(4)}
  }

  &[data-player-active='true'] .list-shell {
    --striped-list-end-padding: 134px;
  }

  .state-error,
  .state-empty {
    height: 100%;
    min-height: 80px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    color: var(--semi-color-text-2);
    font-size: 11px;
  }

  .state-error {
    color: var(--semi-color-danger);
  }

  .rows {
    /* Row offsets for session anchors must exclude the cover and breadcrumb. */
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
  }

  .list-filler {
    ${stripedListFillerStyles}
  }

  .row {
    ${stripedListRowStyles}
    display: grid;
    grid-template-columns: minmax(0, 1fr) 36px min(24%, 134px) minmax(0, 62px) minmax(max-content, 74px);
    align-items: center;
    gap: 8px;
    padding-inline: 10px;
    cursor: pointer;
    user-select: none;
  }

  .row-main {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .row-icon {
    ${fileNodeIconStyles}
    width: var(--tree-node-icon-size);
    height: var(--tree-node-icon-size);
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .row-track {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .track-position {
    min-width: 0;
    font-variant-numeric: tabular-nums;
    text-align: center;
    color: var(--app-text-secondary);
    font-size: 12px;
    line-height: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .track-position.compact { display: none; }

  @container asmr-viewer (max-width: 470px) {
    .cover-panel { width: 40%; }
    .title { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .meta-panel { gap: 3px; }
    .list-shell { --striped-list-row-height: 42px; }
    .row { grid-template-columns: minmax(0, 1fr) 36px auto; }
    .row .row-type, .track-position.wide { display: none; }
    .track-position.compact { display: block; text-align: left; }
  }

  .row-name {
    min-width: 0;
    font-size: 12px;
    font-weight: 500;
    color: var(--semi-color-text-0);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-file-labels {
    display: flex;
    align-items: center;
  }

  .row-type,
  .row-size {
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: right;
    color: var(--semi-color-text-2);
    font-size: 10px;
    font-weight: 500;
    white-space: nowrap;
  }

  .asmr-player-bar {
    height: 50px;
    flex-shrink: 0;
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    padding: 6px 8px 0;
    border-top: 1px solid var(--semi-color-border);
    background: color-mix(in srgb, var(--semi-color-bg-0) 95%, transparent);
    overflow: hidden;
  }

  .player-progress-line {
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    width: 100%;
    margin: 0;
    accent-color: var(--semi-color-primary);
    height: 4px;
  }

  .player-progress-line::-webkit-slider-thumb {
    width: 0;
    height: 0;
    opacity: 0;
    appearance: none;
  }

  .player-progress-line::-moz-range-thumb {
    width: 0;
    height: 0;
    opacity: 0;
    border: none;
  }

  .player-progress-line::-ms-thumb {
    width: 0;
    height: 0;
    opacity: 0;
    border: none;
  }

  .player-track {
    min-width: 0;
    justify-self: start;
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
  }

  .player-track-icon {
    width: 18px;
    height: 18px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--semi-color-primary);
    background: color-mix(in srgb, var(--semi-color-primary-light-default) 85%, transparent);
    flex-shrink: 0;
  }

  .player-track-icon .semi-icon {
    font-size: 12px;
  }

  .player-track-name {
    min-width: 0;
    font-size: 11px;
    font-weight: 500;
    color: var(--semi-color-text-1);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .player-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
    white-space: nowrap;
    justify-self: center;
  }

  .player-main-toggle {
    min-width: 30px;
    height: 30px;
  }

  .player-right {
    min-width: 0;
    justify-self: end;
    display: flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .player-time-inline {
    min-width: 90px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .player-time-sep {
    font-size: 10px;
    color: var(--semi-color-text-2);
  }

  .player-time {
    width: auto;
    font-size: 10px;
    color: var(--semi-color-text-2);
    text-align: center;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    flex-shrink: 0;
  }

  .asmr-player-bar .semi-button {
    min-height: 28px;
    padding: 0 8px;
    border-radius: 6px;
  }

  .asmr-player-bar .semi-button-icon {
    font-size: 14px;
  }

  .audio-player-bar {
    ${floatingViewerDockSurfaceStyles}
    --player-dock-bottom: 28px;
    position: absolute;
    z-index: 5;
    left: 50%;
    bottom: var(--player-dock-bottom);
    transform: translateX(-50%);
    box-sizing: border-box;
    width: var(--audio-dock-width);
    min-height: 76px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    align-content: center;
    column-gap: 12px;
    row-gap: 0;
    padding: 12px 16px 10px;
    border-radius: ${AUDIO_DOCK_RADIUS}px;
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
    stroke: var(--semi-color-fill-1);
  }

  .audio-player-bar[data-meteor-active='true'] .audio-dock-progress-fill {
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

  .player-brief {
    min-width: 0;
    height: 48px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0;
    color: inherit;
    text-align: left;
  }

  .audio-cover.mini {
    width: 42px;
    height: 42px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    border-radius: var(--app-radius-small);
    color: color-mix(in srgb, var(--semi-color-primary) 74%, var(--semi-color-text-1));
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--semi-color-primary-light-default) 66%, var(--semi-color-bg-1)), var(--semi-color-fill-0));
  }

  .audio-cover.mini img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .player-track {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .player-title {
    max-width: 230px;
    font-size: 12px;
    line-height: 1.25;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .player-artist {
    color: var(--semi-color-text-2);
    font-size: 11px;
    line-height: 1.2;
  }

  .audio-player-bar .player-controls {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    grid-column: 2;
  }

  .player-extra {
    min-width: 0;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .audio-player-bar .semi-button {
    ${floatingAudioDockButtonStyles}
  }

  .time-display {
    color: var(--semi-color-text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11px;
    white-space: nowrap;
  }

  @container asmr-viewer (max-width: 820px) {
    &[data-player-active='true'] .list-shell {
      --striped-list-end-padding: 154px;
    }

    .audio-player-bar {
      --player-dock-bottom: 24px;
      --audio-dock-width: calc(100% - 24px);
      width: var(--audio-dock-width);
      column-gap: 10px;
    }

    .player-extra {
      grid-column: 1 / -1;
      justify-content: center;
      flex-wrap: wrap;
      margin-top: 6px;
      row-gap: 6px;
    }
  }

  @container asmr-viewer (max-width: 440px) {
    &[data-player-active='true'] .list-shell {
      --striped-list-end-padding: 226px;
    }

    .audio-player-bar {
      --player-dock-bottom: 20px;
      grid-template-columns: minmax(0, 1fr);
      padding-inline: 12px;
    }

    .player-track {
      min-width: 0;
    }

    .player-brief {
      justify-content: center;
    }

    .audio-player-bar .player-controls {
      grid-column: 1;
      margin-top: 6px;
    }
  }

`;
