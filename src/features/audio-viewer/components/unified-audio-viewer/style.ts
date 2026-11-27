import styled from 'styled-components';
import { floatingViewerDockSurfaceStyles } from '@/components/ui/floating-viewer-dock-styles';
import { buttonStyles, interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { AUDIO_DOCK_RADIUS } from './audio-dock-progress-geometry';

const SONG_ROW_RADIUS = 14;

export const UnifiedAudioViewerWrapper = styled.div`
  /* Shared by bare audio, semantic audio folders, and audio archives. */
  width: 100%;
  height: 100%;
  min-height: 0;
  container: audio-viewer / inline-size;
  --audio-dock-width: min(900px, calc(100% - 32px));
  display: flex;
  flex-direction: column;
  color: var(--semi-color-text-0);
  background:
    linear-gradient(180deg, transparent 4px, color-mix(in srgb, var(--semi-color-primary-light-default) 8%, transparent) 58px, transparent max(38%, 96px)),
    var(--app-bg);
  overflow: hidden;

  .archive-main {
    --song-columns: 34px 44px minmax(0, 1.4fr) minmax(0, 0.8fr) 30px 64px;
    --song-gap: 12px;
    --song-row-height: 44px;
    --song-stripe: color-mix(in srgb, var(--app-text) 4%, var(--app-bg));
    --archive-player-clearance: 92px;
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 12px 10px var(--archive-player-clearance);
    background: var(--app-bg);
    ${workspaceScrollbarStyles}

    > * { flex-shrink: 0; }
  }

  .archive-header {
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 1px 6px 9px;
  }

  .archive-title-wrap {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .archive-header h2 {
    margin: 0;
    max-width: min(520px, 62vw);
    font-size: 16px;
    line-height: 1.25;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .badge {
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
    height: 18px;
    padding: 0 7px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--semi-color-primary) 24%, transparent);
    color: color-mix(in srgb, var(--semi-color-primary) 72%, var(--semi-color-text-0));
    background: color-mix(in srgb, var(--semi-color-primary-light-default) 72%, var(--semi-color-bg-1));
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
  }

  .archive-header-actions {
    display: flex;
    align-items: center;
    min-width: 0;
    gap: 14px;
  }

  .archive-search {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    width: 180px;
    min-width: 90px;
    height: 32px;
    gap: 6px;
    padding: 0 4px 0 8px;
    border-radius: var(--app-radius-medium);
    color: var(--app-text-secondary);
    background: var(--app-fill-default);
  }

  .archive-search:focus-within {
    box-shadow: inset 0 0 0 1px var(--app-focus-border);
  }

  .archive-search input {
    flex: 1 1 0;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    appearance: none;
    outline: none;
    background: transparent;
    color: var(--app-text);
    font: inherit;
    font-size: 13px;
  }

  .archive-search input::placeholder {
    color: var(--app-text-muted);
    opacity: 1;
  }

  .archive-search input::-webkit-search-cancel-button {
    display: none;
  }

  .archive-search-clear {
    ${buttonStyles('quiet')}
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--app-radius-medium);
    color: var(--app-text-secondary);
    cursor: pointer;
  }

  .archive-count {
    flex-shrink: 0;
    color: var(--semi-color-text-2);
    font-size: 12px;
  }

  .state-wrap {
    min-height: 132px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
    font-size: 12px;
    text-align: center;
  }

  .state-wrap.state-error {
    color: var(--semi-color-danger);
  }

  .state-wrap.loading-more {
    min-height: 72px;
  }

  .archive-search-more {
    display: flex;
    justify-content: center;
    padding: 12px 0;
  }

  .archive-search-more button {
    ${buttonStyles('secondary')}
    min-height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--app-radius-medium);
    font-size: 12px;
    cursor: pointer;
  }

  .song-list {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .song-list-filler {
    position: relative;
    flex: 1 0 0px;
    container: song-list-space / size;
    pointer-events: none;

    @container song-list-space (height > 0px) {
      &::before {
        content: '';
        position: absolute;
        inset: 0 0 auto;
        /* Extend the short-list decoration into the dock clearance. */
        height: calc(100% + var(--archive-player-clearance));
        background-color: var(--song-stripe);
        mask-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='100%25' height='50%25' rx='${SONG_ROW_RADIUS}'/%3E%3C/svg%3E");
        mask-size: 100% calc(2 * var(--song-row-height));
        mask-repeat: repeat-y;
      }
    }

    &[data-first-row='plain']::before {
      mask-position: 0 calc(-1 * var(--song-row-height));
    }
  }

  .song-list-header {
    display: grid;
    grid-template-columns: var(--song-columns);
    align-items: center;
    gap: var(--song-gap);
    min-height: 34px;
    margin-bottom: 5px;
    padding: 0 11px 0 7px;
    border-bottom: 1px solid var(--app-border);
    color: var(--app-text-secondary);
    font-size: 12px;
    font-weight: 700;
  }

  .song-header-title,
  .song-header-duration {
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .song-header-sort {
    color: var(--semi-color-success);
    font-size: 11px;
  }

  .song-header-duration {
    justify-content: center;
  }

  .song-row {
    display: grid;
    grid-template-columns: var(--song-columns);
    align-items: center;
    gap: var(--song-gap);
    height: var(--song-row-height);
    padding: 5px 11px 5px 7px;
    border-radius: ${SONG_ROW_RADIUS}px;
    cursor: default;
  }

  .song-row:nth-child(even) {
    background-color: var(--song-stripe);
  }

  .song-row.is-selected {
    background-color: var(--app-control-selected-bg);
  }

  .song-index {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--semi-color-text-2);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .song-row.is-playing .song-index {
    color: var(--semi-color-primary);
  }

  .song-cover-button {
    position: relative;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    cursor: pointer;
    overflow: hidden;
  }

  .audio-cover {
    width: 100%;
    height: 100%;
    border-radius: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    color: color-mix(in srgb, var(--semi-color-primary) 74%, var(--semi-color-text-1));
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--semi-color-primary-light-default) 66%, var(--semi-color-bg-1)), var(--semi-color-fill-0));
  }

  .audio-cover img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  .audio-cover.is-empty {
    color: transparent;
    background: color-mix(in srgb, var(--semi-color-fill-0) 38%, transparent);
    box-shadow: none;
  }

  .cover-play {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    background: rgba(0, 0, 0, 0.38);
    opacity: 0;
    transition: opacity 0.14s ease;
  }

  .song-cover-button:hover .cover-play,
  .song-row.is-playing .cover-play {
    opacity: 1;
  }

  .song-primary,
  .player-track {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .song-title-line {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .song-title,
  .song-album,
  .player-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .song-title {
    font-size: 13px;
    line-height: 1.25;
    font-weight: 700;
  }

  .song-artist,
  .player-artist {
    color: var(--semi-color-text-2);
    font-size: 11px;
    line-height: 1.2;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .song-pill {
    flex-shrink: 0;
    height: 16px;
    display: inline-flex;
    align-items: center;
    padding: 0 4px;
    border-radius: 3px;
    border: 1px solid color-mix(in srgb, var(--semi-color-warning) 40%, transparent);
    color: color-mix(in srgb, var(--semi-color-warning) 72%, var(--semi-color-text-0));
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
  }

  .song-album,
  .song-duration {
    color: var(--semi-color-text-2);
    font-size: 12px;
  }

  .song-duration {
    text-align: center;
    font-variant-numeric: tabular-nums;
  }

  .row-icon-button {
    ${interactiveItemStyles}
    width: 28px;
    height: 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--app-radius-medium);
    color: var(--semi-color-text-2);
    background: transparent;
    cursor: pointer;
    opacity: 0;
  }

  .song-row:hover .row-icon-button,
  .row-icon-button:focus-visible,
  .song-row.is-playing .row-icon-button {
    opacity: 1;
  }

  .row-icon-button:hover {
    color: var(--app-text);
  }

  .audio-player-bar {
    position: relative;
    flex-shrink: 0;
    height: 76px;
    display: grid;
    grid-template-columns: minmax(180px, 1fr) minmax(190px, auto) minmax(280px, 1fr);
    align-items: center;
    gap: 18px;
    padding: 10px 16px 9px;
    border-top: 1px solid var(--semi-color-border);
    background: color-mix(in srgb, var(--semi-color-bg-1) 94%, transparent);
    box-shadow: 0 -8px 22px rgba(0, 0, 0, 0.08);
  }

  .player-progress {
    position: absolute;
    top: -5px;
    left: 0;
    right: 0;
    z-index: 2;
    height: 11px;
  }

  .player-progress input {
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

  .player-progress input::-webkit-slider-runnable-track {
    height: 11px;
    background: transparent;
  }

  .player-progress input::-webkit-slider-thumb {
    width: 1px;
    height: 11px;
    appearance: none;
    border: 0;
    background: transparent;
  }

  .player-progress input::-moz-range-track {
    height: 11px;
    border: 0;
    background: transparent;
  }

  .player-progress input::-moz-range-thumb {
    width: 1px;
    height: 11px;
    border: 0;
    background: transparent;
  }

  .player-progress input:disabled {
    cursor: default;
  }

  .player-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    top: 5px;
    height: 4px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--semi-color-fill-0);
    pointer-events: none;
    transition: box-shadow 0.14s ease;
  }

  .player-progress input:focus-visible + .player-progress-track {
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--player-progress-end) 32%, transparent);
  }

  .player-progress-track > span {
    display: block;
    height: 100%;
    border-radius: 0 999px 999px 0;
    background: linear-gradient(
      90deg,
      var(--player-progress-start) 0%,
      var(--player-progress-end) 100%
    );
  }

  .player-brief {
    min-width: 0;
    height: 48px;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0;
    border: 0;
    color: inherit;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .player-brief:disabled {
    opacity: 1;
    cursor: default;
  }

  .player-cover-trigger {
    position: relative;
    flex-shrink: 0;
    width: 42px;
    height: 42px;
    display: block;
  }

  .audio-cover.mini {
    width: 42px;
    height: 42px;
  }

  .player-cover-toggle {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 5px;
    color: #fff;
    background: rgba(0, 0, 0, 0.42);
    font-size: 16px;
    opacity: 0;
    transform: translateY(2px);
    transition: opacity 0.14s ease, transform 0.14s ease;
  }

  .player-brief:hover .player-cover-toggle,
  .player-brief:focus-visible .player-cover-toggle,
  &.is-expanded .player-cover-toggle {
    opacity: 1;
    transform: translateY(0);
  }

  .player-title {
    max-width: 230px;
    font-size: 12px;
    line-height: 1.25;
    font-weight: 700;
  }

  .player-controls,
  .player-extra {
    display: flex;
    align-items: center;
  }

  .player-controls {
    justify-content: center;
    gap: 12px;
  }

  .player-controls .play-main {
    width: 36px;
    height: 36px;
    min-width: 36px;
  }

  .player-extra {
    justify-content: flex-end;
    gap: 8px;
    min-width: 0;
  }

  .time-display {
    color: var(--semi-color-text-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11px;
    white-space: nowrap;
  }

  .expanded-player {
    flex: 1;
    min-height: 0;
    position: relative;
    display: grid;
    /* Equal columns share the floating dock's centered play-button axis. */
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(320px, 1fr) clamp(64px, 8vh, 96px);
    align-items: center;
    column-gap: clamp(64px, 7cqw, 112px);
    row-gap: 18px;
    padding: 28px clamp(24px, 5cqw, 96px) 16px;
    background:
      linear-gradient(180deg, var(--app-bg) 4px, transparent 80px),
      radial-gradient(circle at 18% 22%, color-mix(in srgb, var(--semi-color-primary-light-default) 42%, transparent), transparent 34%),
      linear-gradient(180deg, color-mix(in srgb, var(--semi-color-bg-1) 82%, transparent), var(--app-bg));
    border-bottom: 1px solid var(--semi-color-border);
  }

  &.is-expanded .archive-main {
    display: none;
  }

  .expanded-state {
    grid-column: 1 / -1;
    grid-row: 1 / -1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
    font-size: 12px;
    text-align: center;
  }

  .expanded-state.state-error {
    color: var(--semi-color-danger);
  }

  .expanded-cover-wrap {
    display: flex;
    justify-content: flex-end;
    min-width: 0;
    transform: translateY(25px);
  }

  .audio-cover.large {
    width: min(300px, 100%);
    height: auto;
    min-width: 0;
    min-height: 0;
    aspect-ratio: 1;
    border-radius: 10px;
    font-size: 68px;
    box-shadow: 0 24px 58px rgba(0, 0, 0, 0.22);
  }

  .audio-cover.large.is-empty {
    box-shadow: none;
  }

  .expanded-lyrics {
    --audio-lyrics-top: max(0px, calc(25vh - var(--audio-viewer-window-top, 0px) - 28px));
    min-width: 0;
    min-height: 0;
    height: calc(100% - var(--audio-lyrics-top));
    max-height: 740px;
    margin-top: var(--audio-lyrics-top);
    transform: translateY(-25px);
    align-self: start;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .expanded-spectrum {
    grid-column: 1 / -1;
    width: min(100%, var(--audio-dock-width));
    height: 100%;
    min-height: 0;
    justify-self: center;
  }

  .expanded-title {
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: clamp(28px, 2.4cqw, 36px);
    line-height: 1.25;
    font-weight: 800;
  }

  .expanded-subtitle {
    flex-shrink: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--semi-color-text-2);
    font-size: 12px;
  }

  .lyrics-stage {
    flex: 1;
    min-height: 0;
    container: audio-lyrics / size;
    padding-right: 2px;
    overflow: auto;
    ${workspaceScrollbarStyles}
    scrollbar-width: none;
    -ms-overflow-style: none;
    &::-webkit-scrollbar {
      width: 0;
      height: 0;
    }
    /* Keep the opening lines visible until the stage starts scrolling. */
    mask-image:
      linear-gradient(180deg, #000 0%, #000 85%, transparent 100%);
    mask-size: 100% 100%;
    mask-position: left top;
    mask-repeat: no-repeat;
    &[data-scrolled='true'] {
      mask-image:
        linear-gradient(180deg, transparent 0%, #000 15%, #000 85%, transparent 100%);
    }
  }

  .lyric-roller {
    min-height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    gap: 14px;
    /* Keep enough tail space for the last cue to reach the cover-aligned anchor. */
    padding: 0 0 var(--audio-lyrics-tail-space, 50cqh);
  }

  .lyric-line {
    position: relative;
    margin: 0;
    width: fit-content;
    max-width: min(720px, 100%);
    padding: 0;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: 17px;
    line-height: 1.55;
    font-weight: 700;
    color: var(--semi-color-text-2);
    text-align: left;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    cursor: pointer;
    opacity: 0.48;
    transform-origin: left center;
    transition:
      opacity 0.18s ease,
      color 0.18s ease,
      transform 0.18s ease;
  }

  .lyric-line:hover {
    opacity: 0.78;
    color: var(--semi-color-text-1);
  }

  .lyric-line.is-focus {
    font-size: 25px;
    font-weight: 850;
    opacity: 1;
    transform: translateX(2px);
    color: transparent;
    background:
      linear-gradient(
        90deg,
        color-mix(in srgb, var(--semi-color-primary) 74%, var(--semi-color-text-0)) 0%,
        color-mix(in srgb, var(--semi-color-primary) 74%, var(--semi-color-text-0)) var(--lyric-progress),
        var(--semi-color-text-0) var(--lyric-progress),
        var(--semi-color-text-0) 100%
      );
    background-clip: text;
    -webkit-background-clip: text;
    will-change: background;
  }

  .lyric-line.muted {
    color: var(--semi-color-text-2);
    font-size: 14px;
    font-weight: 500;
  }

  @media (max-width: 860px) {
    .audio-player-bar {
      grid-template-columns: minmax(130px, 1fr) auto;
      gap: 10px;
    }

    .player-extra {
      display: none;
    }
  }

  @container audio-viewer (max-width: 760px) {
    .archive-main {
      --song-columns: 28px 40px minmax(0, 1fr) 28px 54px;
      --song-gap: 8px;
    }

    .song-album,
    .song-list-header > span:nth-child(4) {
      display: none;
    }
  }

  @container audio-viewer (max-width: 460px) {
    .archive-header {
      flex-wrap: wrap;
      row-gap: 7px;
    }

    .archive-header-actions {
      margin-left: auto;
    }
  }

  &[data-viewer-mode='archive'],
  &[data-viewer-mode='folder'],
  &[data-viewer-mode='bare'] {
    position: relative;
    --audio-dock-width: min(900px, calc(100% - 32px));

    .archive-main {
      --archive-player-clearance: 128px;
    }

    .expanded-player {
      /* Keep the spectrum close to the floating dock without letting it overlap. */
      padding-bottom: 120px;
      overflow: auto;
      ${workspaceScrollbarStyles}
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
      height: auto;
      min-height: 76px;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-content: center;
      column-gap: 12px;
      row-gap: 0;
      padding: 12px 16px 10px;
      border-radius: ${AUDIO_DOCK_RADIUS}px;
    }

    .audio-dock-progress {
      position: absolute;
      /* Match the dock's border box, including its 1px surface border. */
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

    .audio-player-bar[data-meteor-active='true'] .audio-dock-progress-fill { opacity: 0; }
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

    .player-cover-trigger,
    .audio-player-bar .semi-button {
      color: var(--app-text-secondary);
      background: transparent;
      border-radius: var(--app-radius-medium);
      box-shadow: none;
      ${interactiveItemStyles}

      &:not(:disabled):not([aria-disabled='true']):hover {
        color: var(--app-text);
      }
    }

    .player-brief {
      cursor: default;
    }

    .player-cover-trigger {
      padding: 0;
      border: 0;
      cursor: pointer;
    }

    .player-cover-toggle,
    .player-brief:hover .player-cover-toggle {
      opacity: 0;
      transform: translateY(2px);
    }

    .player-cover-trigger:hover .player-cover-toggle,
    .player-cover-trigger:focus-visible .player-cover-toggle {
      opacity: 1;
      transform: translateY(0);
    }

    .player-controls {
      grid-column: 2;
    }

    .audio-player-bar .semi-button.play-main:not(:disabled):not([aria-disabled='true']) {
      &, &:hover, &:active, &:focus-visible { color: var(--app-accent); }
    }

    .player-extra {
      display: flex;
      flex-wrap: wrap;
      row-gap: 6px;
    }

    @container audio-viewer (max-width: 760px) {
      .archive-main {
        --archive-player-clearance: 148px;
      }

      .audio-player-bar {
        --player-dock-bottom: 24px;
        --audio-dock-width: calc(100% - 24px);
        width: var(--audio-dock-width);
        column-gap: 10px;
      }

      .expanded-player {
        padding-bottom: 128px;
      }

      .player-extra {
        grid-column: 1 / -1;
        justify-content: center;
        flex-wrap: wrap;
        margin-top: 6px;
        row-gap: 6px;
      }

      .expanded-player {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto auto 64px;
        align-items: start;
        gap: 18px;
        padding: 28px 20px 128px;
      }

      .expanded-lyrics {
        height: auto;
        max-height: none;
        margin-top: 0;
        transform: none;
      }

      .expanded-cover-wrap {
        justify-content: center;
        padding-right: 0;
        transform: none;
      }

      .lyrics-stage {
        flex: none;
        height: clamp(280px, 54vh, 600px);
      }

      .audio-cover.large {
        width: min(260px, 100%);
        height: auto;
        min-width: 0;
        min-height: 0;
        aspect-ratio: 1;
      }
    }

    @container audio-viewer (max-width: 440px) {
      .archive-main {
        --archive-player-clearance: 220px;
      }

      .audio-player-bar {
        --player-dock-bottom: 20px;
        grid-template-columns: minmax(0, 1fr);
        padding-inline: 12px;
      }

      .expanded-player {
        padding-bottom: 176px;
      }

      .player-brief {
        justify-content: center;
      }

      .player-controls {
        grid-column: 1;
        margin-top: 6px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .player-cover-toggle {
        transition: none;
      }
    }
  }
`;
