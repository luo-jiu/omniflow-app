import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { archiveViewerThemeStyles } from '../archive-card-theme';

export const GalleryArchiveViewerWrapper = styled.div`
  --archive-card-min-width: 220px;
  --archive-card-gap: 12px;

  position: relative;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  ${archiveViewerThemeStyles}

  .gallery-archive-surface {
    flex: 1;
    min-height: 0;
    overflow: auto;
    scrollbar-gutter: stable;
    padding: 18px 18px 64px;
    ${workspaceScrollbarStyles}
  }

  .gallery-archive-grid {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--archive-card-min-width)), 1fr));
    justify-content: start;
    align-items: start;
    gap: var(--archive-card-gap);
  }

  .gallery-album-card {
    width: 100%;
    min-width: 0;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 5px;
    border: 0;
    border-radius: 9px;
    padding: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
    contain: layout paint style;
    content-visibility: auto;
    contain-intrinsic-size: 0 calc(220px * var(--archive-card-zoom, 1) + 25px);
    ${focusVisibleStyles}
  }

  .gallery-album-stack {
    position: relative;
    width: 100%;
    flex: 0 0 auto;
    aspect-ratio: 1 / 1;
    border-radius: 9px;
    overflow: hidden;
  }

  .gallery-album-cover {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: var(--semi-color-fill-0);
  }

  .gallery-album-cover img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    user-select: none;
    pointer-events: none;
  }

  .gallery-album-caption {
    display: flex;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    gap: 6px;
    padding-inline: 2px;
    font-size: 13px;
    font-weight: 500;
    line-height: 20px;
  }

  .gallery-album-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .gallery-album-badge {
    flex: none;
    padding-inline: 5px;
    border-radius: 4px;
    color: var(--app-text-secondary);
    background: var(--semi-color-fill-0);
    font-size: 11px;
    line-height: 18px;
  }

  .gallery-album-card:not(:disabled):not([aria-disabled='true']):is(:hover, :active) .gallery-album-stack::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 4;
    border-radius: inherit;
    box-shadow: inset 0 0 0 1px var(--app-focus-border);
    pointer-events: none;
  }

  .gallery-album-card:not(:disabled):not([aria-disabled='true']):active .gallery-album-stack::after {
    box-shadow: inset 0 0 0 1px var(--app-accent-active);
  }

  .gallery-album-placeholder {
    position: absolute;
    inset: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
  }

  .state-wrap, .archive-load-more {
    min-height: 36px;
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    text-align: center;
  }

  .state-wrap { min-height: 160px; }
  .archive-load-more { color: var(--app-text-secondary); }
`;
