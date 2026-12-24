import React from 'react';
import styled, { createGlobalStyle, css } from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { MAIN_SCROLLABLE_PANE, WORKSPACE_HEADER_HEIGHT, workspaceHeaderFade } from '@/components/ui/workspace-scroll-fade';
import { WorkspaceViewModeGroup } from '@/components/ui/workspace-view-mode-controls';
import { stripedListStyles } from '@/components/ui/striped-list-styles';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { BOOKMARK_BAR_GAP, BOOKMARK_MORE_WIDTH } from '@/features/embedded-browser/bookmarks/tree';
import {
  WORKSPACE_TOOLBAR_BUTTON_GAP as TOOLBAR_ACTION_GAP,
  workspaceToolbarIconButtonStyles,
  workspaceToolbarSurfaceStyles,
} from '@/components/ui/workspace-toolbar-styles';
import {
  BOOKMARK_FONT_SIZE,
  BOOKMARK_ICON_SIZE,
  BOOKMARK_ITEM_HEIGHT,
  BOOKMARK_ITEM_MIN_WIDTH,
  BOOKMARK_TOOLBAR_HEIGHT,
  BOOKMARK_TOOLBAR_INLINE_PADDING,
  BROWSER_INPUT_FONT_SIZE,
  BROWSER_INPUT_HEIGHT,
  BROWSER_TAB_FONT_SIZE,
  BROWSER_TAB_HEIGHT,
  BROWSER_TAB_ICON_SIZE,
  CONTENT_TOOLBAR_COLLAPSED_SAFE_SPACE,
  CONTENT_TOOLBAR_HEIGHT,
  DEFAULT_SIDE_PANEL_WIDTH,
  FULLSCREEN_SIDE_PANEL_TOGGLE_VISUAL_LEFT,
  MACOS_SIDE_PANEL_TOGGLE_VISUAL_LEFT,
  SIDE_PANEL_COLLAPSE_ANIMATION_MS,
  SIDE_PANEL_TOGGLE_LEFT,
  SIDE_PANEL_TOGGLE_SIZE,
  SIDE_PANEL_TOGGLE_TOP,
  SIDE_PANEL_TOGGLE_VISUAL_LEFT,
  TOOLBAR_ACTION_BUTTON_SIZE,
  TOOLBAR_ACTION_ICON_SIZE,
  WINDOWS_CONTENT_TOOLBAR_COLLAPSED_SAFE_SPACE,
  WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT,
} from './layout-constants';
import {
  sidePanelCompactIconButtonStyles,
  sidePanelIconButtonBaseStyles,
} from './icon-button-styles';

const SIDE_PANEL_RESIZE_HANDLE_WIDTH = 6;

export const ToolbarSidePanelMotionProperty = createGlobalStyle`
  @property --toolbar-side-panel-width {
    syntax: '<length>';
    inherits: false;
    initial-value: ${DEFAULT_SIDE_PANEL_WIDTH}px;
  }
`;

export const ArchiveReturnIconSlot = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;

  svg,
  svg path {
    fill: #16a34a;
    stroke: #16a34a;
  }

  body[theme-mode="dark"] & svg,
  body[theme-mode="dark"] & svg path {
    fill: #4ade80;
    stroke: #4ade80;
  }
`;

export const DetailWrapper = styled.div`
  --workspace-nav-accent: var(--app-nav-active);
  /* Only the main frame has an inset sidebar. Detached windows keep the base row. */
  --workspace-toolbar-inset: var(--shell-toolbar-inset, 0px);
  --workspace-toolbar-height: calc(${CONTENT_TOOLBAR_HEIGHT}px + var(--workspace-toolbar-inset));
  --workspace-header-height: calc(${WORKSPACE_HEADER_HEIGHT}px + var(--workspace-toolbar-inset));
  --side-panel-toggle-top: calc(${SIDE_PANEL_TOGGLE_TOP}px + var(--workspace-toolbar-inset));
  --sidebar-solid-bg: var(--app-bg-sidebar);
  --sidebar-material-tint: color-mix(in srgb, var(--app-bg-sidebar) 72%, transparent);
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent;
  position: relative;
  /* These inherited values are static targets; only their local CSS consumers animate. */
  --side-panel-visual-width: ${DEFAULT_SIDE_PANEL_WIDTH}px;
  --side-panel-used-width: clamp(0px, var(--side-panel-visual-width), var(--side-panel-max-width, 80vw));
  --content-corner-radius: clamp(0px, var(--side-panel-used-width), 12px);
  --content-toolbar-collapsed-safe-space: ${CONTENT_TOOLBAR_COLLAPSED_SAFE_SPACE}px;
  --side-panel-toggle-visual-left: ${SIDE_PANEL_TOGGLE_VISUAL_LEFT}px;
  --side-panel-toggle-drag-before-width: ${SIDE_PANEL_TOGGLE_LEFT - 8}px;
  --side-panel-toggle-drag-after-left: ${SIDE_PANEL_TOGGLE_LEFT + SIDE_PANEL_TOGGLE_SIZE + 8}px;
  --side-panel-toggle-guard-left: ${SIDE_PANEL_TOGGLE_LEFT - 6}px;
  --side-panel-transition-duration: ${SIDE_PANEL_COLLAPSE_ANIMATION_MS}ms;
  --side-panel-transition-easing: linear;

  /* One continuous sidebar surface also backs the content's rounded cutouts. */
  &::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(var(--side-panel-used-width) + var(--content-corner-radius));
    transition: width var(--side-panel-transition-duration) var(--side-panel-transition-easing);
    pointer-events: none;
    background: var(--sidebar-material-tint);
    backdrop-filter: blur(18px) saturate(125%);
    -webkit-backdrop-filter: blur(18px) saturate(125%);
  }

  body[theme-mode="light"] & {
    --sidebar-solid-bg: color-mix(in srgb, var(--app-panel) 82%, var(--app-bg-sidebar));
    --sidebar-material-tint: color-mix(in srgb, var(--app-panel) 84%, transparent);
  }

  html[data-platform="windows"] & {
    --content-toolbar-collapsed-safe-space: ${WINDOWS_CONTENT_TOOLBAR_COLLAPSED_SAFE_SPACE}px;
    --side-panel-toggle-visual-left: ${WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT}px;
    --side-panel-toggle-drag-before-width: ${Math.max(0, WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT - 6)}px;
    --side-panel-toggle-drag-after-left: ${WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT + SIDE_PANEL_TOGGLE_SIZE + 8}px;
    --side-panel-toggle-guard-left: ${Math.max(0, WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT - 6)}px;
    background: var(--sidebar-solid-bg);
  }

  html[data-platform="windows"] &::before {
    background: var(--sidebar-solid-bg);
  }

  html[data-platform="macos"] & {
    --side-panel-toggle-visual-left: ${MACOS_SIDE_PANEL_TOGGLE_VISUAL_LEFT}px;
    --content-toolbar-collapsed-safe-space: calc(
      var(--side-panel-toggle-visual-left) + ${SIDE_PANEL_TOGGLE_SIZE + TOOLBAR_ACTION_GAP}px
    );
    --side-panel-toggle-drag-before-width: calc(var(--side-panel-toggle-visual-left) - 6px);
    --side-panel-toggle-drag-after-left: calc(var(--side-panel-toggle-visual-left) + ${SIDE_PANEL_TOGGLE_SIZE + 8}px);
    --side-panel-toggle-guard-left: var(--side-panel-toggle-drag-before-width);
  }

  html[data-platform="macos"][data-window-fullscreen="true"] & {
    --side-panel-toggle-visual-left: ${FULLSCREEN_SIDE_PANEL_TOGGLE_VISUAL_LEFT}px;
  }

  &.is-side-panel-resizing {
    --side-panel-transition-duration: 0ms;
  }
  @media (prefers-reduced-motion: reduce) {
    --side-panel-transition-duration: 0ms;
  }
`;

export const TitlebarSidePanelToggleHost = styled.div`
  position: absolute;
  left: var(--side-panel-toggle-visual-left);
  top: var(--side-panel-toggle-top);
  z-index: 3200;
  width: ${SIDE_PANEL_TOGGLE_SIZE}px;
  height: ${SIDE_PANEL_TOGGLE_SIZE}px;
  pointer-events: auto;
  -webkit-app-region: no-drag !important;

  &,
  * {
    -webkit-app-region: no-drag !important;
  }
`;

export const TitlebarSidePanelToggleDragGuard = styled.div`
  display: none;

  html[data-platform="macos"] & {
    display: block;
    position: absolute;
    left: var(--side-panel-toggle-visual-left);
    top: var(--side-panel-toggle-top);
    width: ${SIDE_PANEL_TOGGLE_SIZE}px;
    height: ${SIDE_PANEL_TOGGLE_SIZE}px;
    pointer-events: none;
    -webkit-app-region: no-drag;
  }
`;

export const TitlebarSidePanelToggleButton = styled.button`
  ${sidePanelIconButtonBaseStyles}
  width: 100%;
  height: 100%;
  pointer-events: auto;
  -webkit-app-region: no-drag !important;

  &.is-active {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  &.is-active:hover {
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  body[theme-mode="dark"] &.is-active {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  body[theme-mode="dark"] &.is-active:hover {
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  &.is-active,
  &.is-active *,
  body[theme-mode="dark"] &.is-active,
  body[theme-mode="dark"] &.is-active * {
    color: var(--workspace-nav-accent);
  }

  &:disabled {
    cursor: default;
    opacity: 0.46;
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }
`;

export const SidePanel = styled.div`
  position: relative;
  z-index: 0;
  width: var(--side-panel-used-width);
  transition: width var(--side-panel-transition-duration) var(--side-panel-transition-easing);
  min-width: 0;
  max-width: var(--side-panel-max-width, 80vw);
  display: flex;
  flex-direction: column;
  background: transparent;
  flex-shrink: 0;
  height: 100%;
  overflow: hidden;
`;

export const ResizeHandle = styled.div`
  /* Straddle the divider without taking layout space or clipping either half. */
  position: relative;
  flex: 0 0 ${SIDE_PANEL_RESIZE_HANDLE_WIDTH}px;
  margin-inline: -${SIDE_PANEL_RESIZE_HANDLE_WIDTH / 2}px;
  height: 100%;
  cursor: col-resize;
  -webkit-app-region: no-drag;
  z-index: 10;
`;

export const SidePanelHeader = styled.div`
  height: var(--workspace-toolbar-height);
  padding-top: var(--workspace-toolbar-inset);
  padding-left: var(--side-panel-toggle-drag-after-left);
  box-sizing: border-box;
  display: flex;
  align-items: center;
  background: transparent;
  -webkit-app-region: no-drag;
  flex-shrink: 0;
  position: relative;
  z-index: 2;

  > [role='group'] {
    margin-right: 11px;
    transform: translateY(1px);
  }

  html[data-platform="macos"] & > [role='group'] {
    transform: none;
  }

  &::before {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    width: var(--side-panel-toggle-drag-before-width);
    height: 100%;
    -webkit-app-region: drag;
  }

  h1 {
    position: relative;
    z-index: 1;
    -webkit-app-region: no-drag;
    font-size: 11px;
    font-weight: 600;
    color: var(--app-text);
    margin: 0;
  }
`;

// Keep the native drag region out of the action buttons' bounds.
export const SidePanelHeaderDragSpace = styled.div`
  flex: 1 1 0;
  min-width: 0;
  align-self: stretch;
  -webkit-app-region: drag;
`;

export const SidePanelTree = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  padding: 5px ${SIDE_PANEL_RESIZE_HANDLE_WIDTH / 2}px 0 7px;
`;

export const SidePanelFooter = styled.div`
  padding: 2px 9px 6px;
  border-top: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;

  .footer-left {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .footer-right {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
  }

  .footer-btn {
    ${sidePanelCompactIconButtonStyles}
  }

  .footer-avatar-btn {
    width: auto;
    height: auto;
    border-radius: 999px;
    padding: 0;
    overflow: hidden;
  }

  .footer-avatar-btn .semi-avatar {
    width: 26px;
    height: 26px;
    flex-shrink: 0;
  }
`;

export const WorkspaceContentSurface = styled.div`
  ${workspaceToolbarSurfaceStyles}
  /* Detached portals inherit the document theme, but not the main workspace surface. */
  --app-bg: color-mix(
    in srgb,
    var(--app-workspace-base, var(--app-panel)) 80%,
    var(--app-workspace-tint, var(--app-panel))
  );
  --semi-color-bg-0: var(--app-bg);
  background: var(--app-bg);
  overflow: hidden;
  display: flex;
  flex-direction: column;
`;

export const ContentArea = styled(WorkspaceContentSurface)`
  position: relative;
  flex: 1;
  min-width: 0;
  height: 100%;
  border-top-left-radius: var(--content-corner-radius);
  border-bottom-left-radius: var(--content-corner-radius);
  /* Paint the outline outside the content so it also borders native browser views. */
  box-shadow: 0 0 0 0.5px var(--app-border-strong);
  transition:
    border-top-left-radius var(--side-panel-transition-duration) var(--side-panel-transition-easing),
    border-bottom-left-radius var(--side-panel-transition-duration) var(--side-panel-transition-easing);
`;

const toolbarActionButtonStyles = css`
  .toolbar-action-btn {
    ${workspaceToolbarIconButtonStyles}
  }

  .toolbar-action-btn .semi-icon {
    width: ${TOOLBAR_ACTION_ICON_SIZE}px;
    height: ${TOOLBAR_ACTION_ICON_SIZE}px;
    font-size: ${TOOLBAR_ACTION_ICON_SIZE}px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .toolbar-action-btn .semi-icon > svg,
  .toolbar-action-btn svg {
    width: ${TOOLBAR_ACTION_ICON_SIZE}px;
    height: ${TOOLBAR_ACTION_ICON_SIZE}px;
    display: block;
  }

  .toolbar-action-btn.is-active {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  .toolbar-action-btn.is-active:hover:not(:disabled) {
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  body[theme-mode="dark"] & .toolbar-action-btn.is-active {
    background: transparent;
    border-color: transparent;
    box-shadow: none;
  }

  body[theme-mode="dark"] & .toolbar-action-btn.is-active:hover:not(:disabled) {
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  .toolbar-action-btn.is-active,
  .toolbar-action-btn.is-active *,
  body[theme-mode="dark"] & .toolbar-action-btn.is-active,
  body[theme-mode="dark"] & .toolbar-action-btn.is-active * {
    color: var(--workspace-nav-accent);
  }

  && .toolbar-action-btn.is-active .app-outline-icon,
  && .toolbar-action-btn.is-active .app-outline-icon * {
    color: var(--workspace-nav-accent);
  }
`;

const toolbarBackButtonStyles = css`
  .toolbar-back-btn {
    height: ${TOOLBAR_ACTION_BUTTON_SIZE}px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    cursor: pointer;
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
    -webkit-app-region: no-drag;
  }

  .toolbar-back-btn .semi-icon {
    font-size: ${TOOLBAR_ACTION_ICON_SIZE}px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
  }

  .toolbar-back-btn:hover {
    background: var(--app-hover-bg);
    color: var(--app-text);
  }
`;

const browserChromeBackground = 'color-mix(in srgb, var(--app-accent) 20%, var(--app-bg))';

export const ContentToolbar = styled.div`
  /* Animate width locally so platform safe-space changes still apply immediately. */
  --toolbar-side-panel-width: var(--side-panel-visual-width);
  height: ${CONTENT_TOOLBAR_HEIGHT}px;
  flex-shrink: 0;
  background: var(--app-panel-muted);
  border-top-left-radius: var(--content-corner-radius);
  -webkit-app-region: drag;
  position: relative;
  display: flex;
  align-items: center;
  padding: 0 7px;
  padding-left: max(
    7px,
    calc(var(--content-toolbar-collapsed-safe-space) - var(--toolbar-side-panel-width))
  );
  transition:
    --toolbar-side-panel-width var(--side-panel-transition-duration) var(--side-panel-transition-easing),
    border-top-left-radius var(--side-panel-transition-duration) var(--side-panel-transition-easing);

  &.primary-content-toolbar {
    box-sizing: border-box;
    height: var(--workspace-toolbar-height, ${CONTENT_TOOLBAR_HEIGHT}px);
    padding-top: var(--workspace-toolbar-inset, 0px);
    background: var(--app-bg);
  }

  /* File windows share the same toolbar, tab rail and active pane order. */
  &.primary-content-toolbar:has(+ .file-tabs-bar + ${MAIN_SCROLLABLE_PANE}) {
    z-index: 1;
    background: transparent;

    & + .file-tabs-bar {
      margin-bottom: calc(-1 * var(--workspace-header-height, ${WORKSPACE_HEADER_HEIGHT}px));
      background: transparent;
    }

    & + .file-tabs-bar + * {
      --file-tabs-overlap: var(--workspace-header-height, ${WORKSPACE_HEADER_HEIGHT}px);
      position: relative;
      /* The extended content must not subtract the toolbar's native drag region. */
      -webkit-app-region: initial;

      /* One continuous fade above the active pane, below the toolbar and tab controls. */
      &::after {
        content: '';
        position: absolute;
        inset: 0 0 auto;
        height: var(--file-tabs-overlap);
        z-index: 2;
        pointer-events: none;
        background: var(--workspace-heading, var(--app-bg));
        background-attachment: fixed;
        mask-image: ${workspaceHeaderFade(WORKSPACE_HEADER_HEIGHT)};
      }
    }
  }

  html[data-platform="windows"] &.primary-content-toolbar {
    padding-right: calc(7px + var(--windows-caption-controls-width));
  }

  &::before {
    content: "";
    position: absolute;
    left: var(--side-panel-toggle-guard-left);
    top: 0;
    width: ${SIDE_PANEL_TOGGLE_SIZE + 12}px;
    height: 100%;
    -webkit-app-region: no-drag;
    pointer-events: none;
  }

  &.browser-url-toolbar {
    height: ${BROWSER_INPUT_HEIGHT + 10}px;
    /* The navigation band spans the workspace edge to edge below the tabs. */
    border-top-left-radius: 0;
    background: ${browserChromeBackground};
    padding-left: 7px;
    gap: 4px;

    > .toolbar-left { transform: none; }
    [data-browser-toolbar-more] {
      color: var(--app-text-secondary);
      &:hover, &:focus-visible { color: var(--app-text); }
      svg { width: 16px; height: 16px; }
    }
  }

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: ${TOOLBAR_ACTION_GAP}px;
    -webkit-app-region: no-drag;
    transform: translate(-1px, 1px);
  }

  html[data-platform="macos"] &.primary-content-toolbar {
    --toolbar-side-panel-width: var(--side-panel-used-width);

    &::before {
      content: none;
    }

    > .toolbar-left {
      transform: none;
    }
  }

  .toolbar-spacer {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    -webkit-app-region: drag;
  }

  .browser-tabs-list {
    --browser-add-size: 26px;
    --browser-tab-curve: 8px;
    --browser-tab-gap: clamp(2px, calc(9% / var(--browser-tab-count)), 5px);
    position: relative;
    height: ${CONTENT_TOOLBAR_HEIGHT}px;
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--browser-tab-gap);
    padding-inline-start: var(--browser-tab-curve);
    overflow-x: auto;
    overflow-y: hidden;
    /* Keep the curves visible and the close button clear of the sticky +. */
    scroll-padding-inline: var(--browser-tab-curve) calc(var(--browser-add-size) + var(--browser-tab-curve));
    ${workspaceScrollbarStyles}
    /* Move the native track above the tabs so scrolling never cuts through the join.
       Flip the buttons back in place. Horizontal wheel and drag coordinates stay unchanged. */
    transform: scaleY(-1);
    > button { transform: scaleY(-1); }
    scrollbar-width: auto;
    scrollbar-color: auto;
    &::-webkit-scrollbar { height: 6px; }
  }

  .browser-tabs-list.scroll-mode {
    -webkit-app-region: no-drag;
  }

  .browser-tabs-add {
    position: sticky;
    right: 0;
    z-index: 1;
    width: var(--browser-add-size);
    height: var(--browser-add-size);
    margin-left: calc(var(--browser-tab-curve) - var(--browser-tab-gap));
    padding: 0;
    border-radius: 50%;
    border: 0;
    background: color-mix(in srgb, var(--app-bg) 92%, transparent);
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    cursor: pointer;
    -webkit-app-region: no-drag;
    backdrop-filter: blur(8px);
  }

  .browser-tabs-add:hover {
    background: var(--app-bg-elevated);
    color: var(--app-text);
  }

  .browser-tabs-add,
  .browser-tab-btn,
  .browser-tab-close {
    ${focusVisibleStyles}
  }

  .browser-tab-btn {
    container: browser-tab / inline-size;
    flex: 1 1 0;
    min-width: ${BROWSER_TAB_ICON_SIZE + 2}px;
    max-width: 174px;
    height: ${BROWSER_TAB_HEIGHT}px;
    padding: 0;
    border-radius: var(--app-radius-medium);
    border: 0;
    background: color-mix(in srgb, var(--app-accent) 7%, var(--app-bg));
    color: var(--app-text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    cursor: pointer;
    -webkit-app-region: no-drag;
  }

  .browser-tab-favicon {
    width: ${BROWSER_TAB_ICON_SIZE}px;
    height: ${BROWSER_TAB_ICON_SIZE}px;
    margin-left: 9px;
    flex-shrink: 0;
    border-radius: 3px;
    object-fit: contain;
  }

  .browser-tab-btn[data-discarded] .browser-tab-favicon {
    transform: scale(0.72);
    opacity: 0.75;
    outline: 1px dashed var(--app-text-secondary);
    outline-offset: 2px;
    border-radius: 50%;
  }

  .browser-tab-favicon.favicon-fallback,
  .browser-tab-loading {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
  }

  .browser-tab-loading {
    color: var(--app-accent);
  }

  .browser-tab-loading svg {
    transform-origin: center;
    animation: browser-tab-spin 900ms linear infinite;
  }

  @keyframes browser-tab-spin {
    to { transform: rotate(360deg); }
  }

  @media (prefers-reduced-motion: reduce) {
    .browser-tab-loading svg { animation: none; }
  }

  .browser-tab-btn:hover {
    background: color-mix(in srgb, var(--app-accent) 13%, var(--app-bg));
    color: var(--app-text);
  }

  .browser-tab-btn.active {
    background: ${browserChromeBackground};
    color: var(--app-text);
  }

  /* Internal pages have no navigation band. Keep their selected tab fully rounded. */
  &.primary-content-toolbar:has(~ .browser-url-toolbar) .browser-tab-btn.active {
    position: relative;
    align-self: stretch;
    height: auto;
    /* The rail is flipped, so this margin leaves space at the window's top. */
    margin-bottom: 4px;
    padding-bottom: 4px;
    /* The square base and two outward curves join the tab to the toolbar. */
    border-radius: var(--app-radius-medium) var(--app-radius-medium) 0 0;

    &::before, &::after {
      content: '';
      position: absolute;
      bottom: 0;
      width: var(--browser-tab-curve);
      height: var(--browser-tab-curve);
      pointer-events: none;
      background: radial-gradient(circle var(--browser-tab-curve) at top left, transparent 94%, ${browserChromeBackground} 100%);
    }

    &::before { right: 100%; }
    &::after { left: 100%; transform: scaleX(-1); }
  }

  .browser-tab-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: ${BROWSER_TAB_FONT_SIZE}px;
    line-height: 1.2;
    font-weight: 500;
    text-align: left;
  }

  .browser-tab-close {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    margin: 0 9px 0 auto;
    border: none;
    background: transparent;
    color: inherit;
    cursor: pointer;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    -webkit-app-region: no-drag;
  }

  .browser-tab-close:hover,
  .browser-tab-close:focus-visible {
    color: var(--app-text);
    background: color-mix(in srgb, var(--app-text) 20%, var(--app-bg-elevated));
  }

  /* Give the title the remaining width. The close target shares the icon's
     center, leaving the rest of the tab available for selection. */
  @container browser-tab (width < 88px) {
    .browser-tab-title { margin-right: 9px; }
    .browser-tab-close {
      position: absolute;
      left: 10px;
      width: 16px;
      height: 16px;
      margin: 0;
      opacity: 0;
    }

    .browser-tab-btn:has(> .browser-tab-close:is(:hover, :focus-visible)) {
      .browser-tab-favicon { visibility: hidden; }
      .browser-tab-close { opacity: 1; }
    }
  }

  @container browser-tab (width < 66px) {
    .browser-tab-title { display: none; }
    .browser-tab-favicon { margin-left: 0; }
    .browser-tab-close { left: auto; }
  }

  .toolbar-browser-form {
    --browser-address-inset: 14px;
    position: relative;
    width: 100%;
    margin: 0;
    display: flex;
    align-items: center;
    -webkit-app-region: no-drag;
  }

  .toolbar-browser-form[data-has-site-info] { --browser-address-inset: 36px; }
  .browser-address-site-info {
    position: absolute;
    inset-inline-start: 5px;
    z-index: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .browser-address-display {
    position: absolute;
    inset: 1px 14px 1px var(--browser-address-inset);
    display: grid;
    grid-template-columns: max-content minmax(0, max-content) minmax(0, 1fr);
    align-items: center;
    overflow: hidden;
    pointer-events: none;
    user-select: none;
    color: var(--app-text-secondary);
    white-space: pre;
    font-size: ${BROWSER_INPUT_FONT_SIZE}px;
  }
  .browser-address-prefix { grid-column: 1; }
  .browser-address-host {
    color: var(--app-text);
    grid-column: 2;
    min-width: 0;
    direction: rtl;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
  }
  .browser-address-tail { grid-column: 3; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .toolbar-browser-form[data-presenting-address] .toolbar-browser-input { color: transparent; }
  .toolbar-browser-input {
    width: 100%;
    height: ${BROWSER_INPUT_HEIGHT}px;
    border-radius: var(--app-radius-large);
    border: 1px solid transparent;
    background: color-mix(in srgb, var(--app-accent) 5%, var(--app-bg));
    color: var(--app-text);
    font-family: inherit;
    padding: 0 13px 0 calc(var(--browser-address-inset) - 1px);
    outline: none;
    font-size: ${BROWSER_INPUT_FONT_SIZE}px;

    &::placeholder { color: var(--app-text-muted); font-weight: 600; }
  }

  .toolbar-browser-input:hover {
    border-color: var(--app-border-strong);
  }

  .toolbar-browser-input:focus {
    border-color: var(--app-focus-border);
    box-shadow: 0 0 0 1px var(--app-focus-border);
  }

  .toolbar-bookmark-error {
    max-width: 115px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--app-text-secondary);
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-right: 4px;
    -webkit-app-region: no-drag;
  }
  .toolbar-right:has(> .workspace-view-toolbar-host:not(:empty)) {
    min-width: 0;

    > .toolbar-action-btn { flex-shrink: 0; }
  }
  .workspace-view-toolbar-host {
    display: flex;
    align-items: center;
    min-width: 0;

    ${WorkspaceViewModeGroup} { padding: 2px; }
    &:empty { display: none; }
    &:not(:empty):not(:last-child)::after {
      content: '';
      height: 14px;
      flex: 0 0 1px;
      margin-inline: 9px 4px;
      background: var(--app-border-strong);
    }
  }
  ${toolbarBackButtonStyles}
  .agent-toolbar-actions { gap: 2px; margin-right: 0; }
  ${toolbarActionButtonStyles}
`;

const bookmarkFaviconStyles = css`
  .bookmark-favicon {
    width: ${BOOKMARK_ICON_SIZE}px;
    height: ${BOOKMARK_ICON_SIZE}px;
    flex: none;
    display: block;
    border-radius: 3px;
    object-fit: contain;
  }

  .bookmark-favicon.favicon-fallback {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-secondary);
  }
`;

export const BookmarkToolbar = styled.div`
  height: ${BOOKMARK_TOOLBAR_HEIGHT}px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--app-border);
  background: ${browserChromeBackground};
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: ${BOOKMARK_BAR_GAP}px;
  padding: 0 ${BOOKMARK_TOOLBAR_INLINE_PADDING}px;
  -webkit-app-region: no-drag;

  .bookmark-bar-list {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    gap: ${BOOKMARK_BAR_GAP}px;
    overflow: hidden;
  }

  .bookmark-item {
    height: ${BOOKMARK_ITEM_HEIGHT}px;
    box-sizing: border-box;
    min-width: ${BOOKMARK_ITEM_MIN_WIDTH}px;
    max-width: 120px;
    border: 1px solid transparent;
    border-radius: var(--app-radius-large);
    background: transparent;
    color: var(--app-text);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 7px;
    cursor: pointer;
    flex-shrink: 0;
    user-select: none;
  }

  .bookmark-item:is(:hover, [aria-expanded="true"]),
  .bookmark-more-btn:is(:hover, [aria-expanded="true"]) {
    background: color-mix(in srgb, var(--app-text) 9%, transparent);
  }

  .bookmark-item.dragging {
    opacity: 0.62;
  }

  .bookmark-item.drop-before {
    box-shadow: inset 2px 0 0 var(--semi-color-primary);
  }

  .bookmark-item.drop-after {
    box-shadow: inset -2px 0 0 var(--semi-color-primary);
  }

  .bookmark-item.drop-inside {
    border-color: var(--semi-color-primary);
    background: var(--app-control-selected-bg);
  }

  ${bookmarkFaviconStyles}

  .bookmark-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: ${BOOKMARK_FONT_SIZE}px;
    line-height: 1.2;
    font-weight: 500;
  }

  .bookmark-more-btn {
    box-sizing: border-box;
    width: ${BOOKMARK_MORE_WIDTH}px;
    height: 26px;
    border-radius: var(--app-radius-large);
    border: 1px solid transparent;
    background: transparent;
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

`;

export const BookmarkContextMenuLayer = styled.div`
  position: fixed;
  top: var(--bookmark-menu-top);
  z-index: 3000;
  -webkit-app-region: no-drag;

  /* Semi measures the main renderer. Anchor each flyout in the document that owns its bookmark. */
  --bookmark-menu-width: clamp(160px, calc(50vw - 8px), 290px);
  .semi-portal-inner:has(> .anchored-submenu) { transform: none !important; }
  .anchored-submenu {
    /* MenuContent paints the rounded panel. Semi's wrapper adds a second inset outline in dark mode. */
    background: transparent;
    box-shadow: none;
    position: fixed;
    top: max(var(--bookmark-menu-top), anchor(top));
    left: clamp(4px, calc(anchor(right) + 4px), calc(100vw - var(--bookmark-menu-width) - 4px));
    position-try-fallbacks: --bookmark-fit-viewport;
  }
  .anchored-submenu.opens-left {
    left: clamp(4px, calc(anchor(left) - var(--bookmark-menu-width) - 4px), calc(100vw - var(--bookmark-menu-width) - 4px));
  }
  @position-try --bookmark-fit-viewport {
    top: auto;
    bottom: 4px;
  }

  [role='menu'] {
    box-sizing: border-box;
    max-height: calc(100dvh - var(--bookmark-menu-top) - 4px);
    overflow-y: auto;
    overscroll-behavior: contain;
    ${workspaceScrollbarStyles}
  }

  ${bookmarkFaviconStyles}
`;

export const SidebarCollapseIcon: React.FC = () => (
  <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
    <rect
      x="3.25"
      y="4.25"
      width="13.5"
      height="11.5"
      rx="2.25"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
    />
    <path
      d="M7.5 4.75V15.25"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      strokeLinecap="round"
    />
  </svg>
);

export const BrowserSettingsContent = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  ${workspaceScrollbarStyles}
  container: browser-settings / inline-size;
  color: var(--app-text);
  background: var(--app-bg);

  .browser-settings-home,
  .browser-settings-panel {
    box-sizing: border-box;
    width: 100%;
    max-width: 920px;
    margin-inline: auto;
    padding: 30px 28px 40px;
  }

  .browser-settings-home {
    max-width: 800px;
  }

  .browser-settings-title {
    margin: 0 0 24px;
    color: var(--app-text);
    font-size: 23px;
    font-weight: 650;
    line-height: 1.3;
  }

  .browser-settings-group + .browser-settings-group {
    margin-top: 24px;
  }

  .browser-settings-group h2 {
    margin: 0 0 8px 2px;
    color: var(--app-text-secondary);
    font-size: 13px;
    font-weight: 600;
    line-height: 1.5;
  }

  .browser-settings-list {
    ${stripedListStyles}
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    overflow: hidden;
  }

  .browser-settings-card {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) 16px;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 60px;
    padding: 11px 15px;
    border: 0;
    border-radius: 0;
    background: var(--app-bg);
    color: var(--app-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }

  .browser-settings-card:nth-child(even) {
    background: var(--striped-list-stripe);
  }

  .browser-settings-card:hover {
    background: var(--app-hover-bg);
  }

  .browser-settings-card:focus-visible {
    outline: 2px solid var(--app-focus-border);
    outline-offset: -2px;
  }

  .browser-settings-glyph {
    display: grid;
    width: 34px;
    height: 34px;
    place-items: center;
    border-radius: var(--app-radius-medium);
    color: var(--app-accent);
    background: color-mix(in srgb, var(--app-accent) 10%, var(--app-bg));
  }

  .browser-settings-copy {
    display: grid;
    gap: 3px;
    overflow-wrap: anywhere;
  }

  .browser-settings-card-title {
    font-size: 14px;
    font-weight: 600;
    line-height: 1.4;
  }

  .browser-settings-card-body {
    font-size: 12px;
    line-height: 1.45;
    color: var(--app-text-secondary);
  }

  @container browser-settings (max-width: 560px) {
    .browser-settings-home,
    .browser-settings-panel {
      padding: 18px 14px 28px;
    }

    .browser-settings-card {
      gap: 10px;
      padding-inline: 10px;
    }
  }
`;

export const ContentBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: grid;
  -webkit-app-region: no-drag;

  & > * {
    grid-area: 1 / 1;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }

  .workspace-pane {
    display: flex;
    min-width: 0;
    min-height: 0;
  }

  .workspace-pane.inactive {
    visibility: hidden;
    pointer-events: none;
  }

  .workspace-pane.active {
    visibility: visible;
    pointer-events: auto;
    z-index: 1;
  }
`;

export const BrowserWorkspace = styled.div`
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  overflow: hidden;
`;

export const BrowserWorkspaceMain = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
`;

export const BrowserWorkspaceAside = styled.div`
  position: relative;
  flex-shrink: 0;
  min-height: 0;
  height: 100%;
  display: flex;
  background: var(--app-bg-elevated);
`;

export const BrowserWorkspaceAsideResizeHandle = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  width: 8px;
  height: 100%;
  cursor: col-resize;
  z-index: 2;

  &:hover {
    background: var(--app-hover-bg);
  }
`;
