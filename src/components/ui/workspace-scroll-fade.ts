import { css } from 'styled-components';

export const WORKSPACE_TOOLBAR_HEIGHT = 38;
export const WORKSPACE_TABS_HEIGHT = 37;
export const WORKSPACE_HEADER_HEIGHT = WORKSPACE_TOOLBAR_HEIGHT + WORKSPACE_TABS_HEIGHT;

// A split pane or an intervening fixed header must keep its own visible boundary.
export const MAIN_SCROLLABLE_PANE = '* > .workspace-pane.active > [data-workspace-content-slot] [data-scroll-under-tabs]:not([data-viewer-header] *)';

// Ease both ends. Short fixed headings need a stronger fade than the full workspace header.
function scrollFade(height: number, power: number, steps: number) {
  const stops = Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const opacity = 1 - t ** power * (1 + power * (1 - t));
    const offset = height * (steps - index) / steps;
    return `color-mix(in srgb, var(--app-bg) ${(opacity * 100).toFixed(2)}%, transparent) calc(100% - ${offset}px)`;
  });
  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}

export const workspaceScrollFade = (height: number) => scrollFade(height, 3, 16);
export const workspaceHeaderFade = (height: number) => scrollFade(height, 2.3, 20);

// Keep fitted sizes and pointer coordinates relative to the unobscured viewer.
// The workspace slot clips the outer edges. Only the space under the tabs is exposed.
export const viewerOverflowUnderTabs = css`
  overflow: clip;
  overflow-clip-margin: var(--file-tabs-overlap, 0px);
`;

// Grow the scrollport upwards without changing the first row or the scroll range.
const extendScrollTop = (overlap: string, paddingTop: number, marginTop = 0) => css`
  margin-top: calc(${marginTop}px - ${overlap});
  padding-top: calc(${paddingTop}px + ${overlap});
  scroll-padding-top: ${overlap};
  scrollbar-width: auto;
  scrollbar-color: auto;
  &::-webkit-scrollbar-track:vertical {
    margin-top: ${overlap};
  }
`;

export const viewerScrollUnderTabs = (paddingTop: number, marginTop = 0) =>
  extendScrollTop('var(--file-tabs-overlap, 0px)', paddingTop, marginTop);

// Fixed column headings and breadcrumbs only have a narrow clear area below their text.
const HEADER_FADE_HEIGHT = 10;
export const fileListHeaderFade = css`
  position: relative;
  z-index: 1;
  &::before {
    content: '';
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background: var(--workspace-heading, var(--app-bg));
    mask-image: ${workspaceScrollFade(HEADER_FADE_HEIGHT)};
  }
  &::before { background-attachment: fixed; }
`;
export const scrollUnderFileListHeader = (paddingTop: number) =>
  extendScrollTop(`${HEADER_FADE_HEIGHT}px`, paddingTop);
