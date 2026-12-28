import styled from 'styled-components';
import { WORKSPACE_HEADER_HEIGHT } from '@/components/ui/workspace-scroll-fade';
import { WORKSPACE_TOOLBAR_BUTTON_GAP as TOOLBAR_ACTION_GAP, workspaceToolbarSurfaceStyles } from '@/components/ui/workspace-toolbar-styles';
import {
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
  WINDOWS_CONTENT_TOOLBAR_COLLAPSED_SAFE_SPACE,
  WINDOWS_SIDE_PANEL_TOGGLE_VISUAL_LEFT,
} from './layout-constants';

// Keep the entry placeholder and the live workspace on the same geometry without importing the workspace.
export const SIDE_PANEL_RESIZE_HANDLE_WIDTH = 6;

export const DetailWrapper = styled.div`
  --workspace-nav-accent: var(--app-nav-active);
  /* Only the main frame has an inset sidebar. Detached windows keep the base row. */
  --workspace-toolbar-inset: var(--shell-toolbar-inset, 0px);
  --workspace-toolbar-height: calc(${CONTENT_TOOLBAR_HEIGHT}px + var(--workspace-toolbar-inset));
  --workspace-header-height: calc(${WORKSPACE_HEADER_HEIGHT}px + var(--workspace-toolbar-inset));
  --side-panel-toggle-top: calc(${SIDE_PANEL_TOGGLE_TOP}px + var(--workspace-toolbar-inset));
  --sidebar-solid-bg: var(--app-bg-sidebar);
  --sidebar-material-tint: color-mix(in srgb, var(--app-bg-sidebar) var(--shell-panel-opacity, 72%), transparent);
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
    --sidebar-material-tint: color-mix(in srgb, var(--app-panel) var(--shell-panel-opacity, 84%), transparent);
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

export const SidePanelTree = styled.div`
  flex: 1;
  min-height: 0;
  overflow: hidden;
  padding: 5px ${SIDE_PANEL_RESIZE_HANDLE_WIDTH / 2}px 0 7px;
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
  --browser-chrome: color-mix(in srgb, var(--app-accent) 20%, var(--app-bg));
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
