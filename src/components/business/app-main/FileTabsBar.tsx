import { getDisplayName } from './file-tab-name';
import React from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import MoreIcon from '@/components/ui/more-icon';
import { fileTabEditorSurface, fileTabSurface } from '@/components/ui/file-tab-surface';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { MAIN_SCROLLABLE_PANE, WORKSPACE_TABS_HEIGHT, workspaceScrollFade } from '@/components/ui/workspace-scroll-fade';
import { FileQuestion } from 'lucide-react';
import { LOCAL_PREVIEW_PREFIX } from '@/features/file-viewer/services/local-preview';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import {
  getDirectoryBuiltInIcon,
  getFileNodeIcon,
} from '@/features/file-explorer/utils/file-node-icon';
import { FILE_NODE_ICON_SLOT_SIZE, fileNodeIconStyles } from '@/features/file-explorer/utils/file-node-icon-styles';
import { moveFileTab, useFileTabDrag, type FileTabDropTarget } from './use-file-tab-drag';
import type { Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

interface FileTabsBarProps {
  tabs: FileViewerTab[];
  activeTabId: string | null;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onContextMenu?: (event: React.MouseEvent<HTMLDivElement>, item: FileTabsBarItem | null) => void;
  onReorder?: (draggedTabId: string, targetTabId: string, position: 'before' | 'after') => void;
  onWorkspaceTabPointerDown?: (event: PointerEvent, tabId: string) => void;
  onItemReorder?: (draggedItemId: string, targetItemId: string, position: 'before' | 'after') => void;
  itemOrder?: string[];
  extraTabs?: FileTabsBarExtraTab[];
}

type SplitTabMember = {
  title: string;
  icon?: React.ReactNode;
  closeLabel: string;
  onClose: () => void;
};

export type FileTabsBarExtraTab = {
  id: string;
  title: string;
  /** Omit for the system icon. Pass null for a text-only tab. */
  icon?: React.ReactNode;
  compactIcon?: boolean;
  splitMembers?: readonly [SplitTabMember, SplitTabMember];
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
};

export type FileTabsBarItem =
  | { id: string; kind: 'file'; tab: FileViewerTab }
  | { id: string; kind: 'extra'; tab: FileTabsBarExtraTab };

type ClosingTabSnapshot = {
  item: FileTabsBarItem;
  index: number;
};

const TAB_CLOSE_COLLAPSE_MS = 160;
const TAB_CLOSE_REMOVE_DELAY_MS = TAB_CLOSE_COLLAPSE_MS + 70;
const TAB_STRIP_START_PADDING = 2;
const TAB_STRIP_TOP_MARGIN = 2;
const TAB_STRIP_TOP_PADDING = 1;
const TAB_STRIP_BOTTOM_PADDING = 4;
const TAB_STRIP_HEIGHT = WORKSPACE_TABS_HEIGHT - TAB_STRIP_TOP_MARGIN - TAB_STRIP_TOP_PADDING - TAB_STRIP_BOTTOM_PADDING;
const TAB_SCROLLBAR_HEIGHT = 7;
const TAB_THUMB_HEIGHT = TAB_STRIP_TOP_MARGIN + TAB_STRIP_TOP_PADDING;
const TAB_SCROLLBAR_INSET = TAB_SCROLLBAR_HEIGHT - TAB_THUMB_HEIGHT;
const TAB_THUMB_RADIUS = TAB_THUMB_HEIGHT / 2;
const TAB_THUMB_TOP_RADIUS = TAB_SCROLLBAR_INSET + TAB_THUMB_RADIUS;
const TAB_SCROLL_FADE_WIDTH = 42;
const TAB_MIN_WIDTH = 88;
const TAB_HORIZONTAL_PADDING = 8;
const TAB_CONTENT_GAP = 6;
const TAB_CLOSE_SIZE = 20;
const TAB_NAME_FONT_SIZE = 12;
const TAB_NAME_FULL_WIDTH_CHARACTERS = 128;
const TAB_CHROME_WIDTH = 2 * (TAB_HORIZONTAL_PADDING + TAB_CONTENT_GAP) + FILE_NODE_ICON_SLOT_SIZE + TAB_CLOSE_SIZE;
const TAB_NAME_MAX_WIDTH = TAB_NAME_FONT_SIZE * TAB_NAME_FULL_WIDTH_CHARACTERS;
const TAB_MAX_WIDTH = TAB_CHROME_WIDTH + TAB_NAME_MAX_WIDTH;
// Match the toolbar's right inset (7 + 4) and half of its 28px refresh button.
const TAB_OVERFLOW_BUTTON_WIDTH = 50;
const TAB_OVERFLOW_GAP = 4;
const TAB_MEMORY_SAMPLE_DELAY_MS = 900;
const TAB_MEMORY_MAX_STALE_MS = 120_000;
const TAB_MEMORY_GLOBAL_COOLDOWN_MS = 8_000;

const TAB_MEMORY_FALLBACK_BY_TYPE: Record<string, number> = {
  image: 64 * 1024 * 1024,
  video: 180 * 1024 * 1024,
  audio: 24 * 1024 * 1024,
  pdf: 72 * 1024 * 1024,
  comic: 120 * 1024 * 1024,
  gallery: 110 * 1024 * 1024,
  asmr: 96 * 1024 * 1024,
  video_archive: 118 * 1024 * 1024,
  asmr_archive: 84 * 1024 * 1024,
  comic_archive: 92 * 1024 * 1024,
  audio_archive: 72 * 1024 * 1024,
  gallery_archive: 88 * 1024 * 1024,
  other: 36 * 1024 * 1024,
};

const TabsFrame = styled.div`
  --file-tabs-bg: var(--app-bg);
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  background: var(--file-tabs-bg);

  &:has(+ [data-workspace-content-slot] [data-text-viewer]),
  &:has(+ * > .workspace-pane.active > [data-workspace-content-slot] [data-text-viewer]) {
    ${fileTabEditorSurface}
  }

  /* Only a single visible pane with no intervening viewer controls can reach the rail. */
  &:has(+ [data-workspace-content-slot] [data-scroll-under-tabs]:not([data-viewer-header] *)),
  &:has(+ ${MAIN_SCROLLABLE_PANE}) {
    z-index: 2;
    margin-bottom: -${WORKSPACE_TABS_HEIGHT}px;
    background: ${workspaceScrollFade(WORKSPACE_TABS_HEIGHT)};

    & + * {
      isolation: isolate;
      --file-tabs-overlap: ${WORKSPACE_TABS_HEIGHT}px;
    }

    & + * [data-scroll-under-tabs]:not([data-scroll-under-tabs='viewer']) {
      scroll-padding-top: var(--file-tabs-overlap);

      /* Keep the first row at its original position and the scroll thumb below the tabs. */
      &::before {
        content: '';
        display: block;
        flex: none;
        height: var(--file-tabs-overlap);
      }
      scrollbar-width: auto;
      scrollbar-color: auto;
      &::-webkit-scrollbar-track:vertical { margin-top: var(--file-tabs-overlap); }
    }
  }
`;

const TabsTopScroll = styled.div<{ $overflow: boolean }>`
  position: absolute;
  left: 0;
  right: 0;
  /* Extend the grab area upwards. The visible thumb ends exactly where the tabs start. */
  top: -${TAB_SCROLLBAR_INSET}px;
  z-index: 6;
  width: 100%;
  min-width: 0;
  height: ${TAB_SCROLLBAR_HEIGHT}px;
  margin-bottom: 0;
  padding: 0;
  box-sizing: border-box;
  overflow-x: scroll;
  overflow-y: hidden;
  opacity: 0;
  pointer-events: ${({ $overflow }) => ($overflow ? 'auto' : 'none')};
  -webkit-app-region: ${({ $overflow }) => ($overflow ? 'no-drag' : 'initial')};
  transition: ${({ $overflow }) => ($overflow ? 'opacity 160ms ease 500ms' : 'none')};

  /* Keep the whole row, including the native thumb's grab area, as one hover target. */
  ${TabsFrame}:hover > &, &:active {
    opacity: ${({ $overflow }) => ($overflow ? 1 : 0)};
    transition-delay: 0s;
  }

  @media (prefers-reduced-motion: reduce) {
    transition-duration: 0s;
  }

  scrollbar-gutter: stable both-edges;
  scrollbar-width: auto;
  /* A non-auto scrollbar-color makes Chromium ignore the custom thumb geometry. */
  scrollbar-color: auto;

  &::-webkit-scrollbar {
    height: ${TAB_SCROLLBAR_HEIGHT}px;
  }

  &::-webkit-scrollbar-track {
    background: var(--app-scrollbar-track);
  }

  &::-webkit-scrollbar-thumb {
    background-color: var(--app-scrollbar-thumb);
    background-clip: padding-box;
    border-top: ${TAB_SCROLLBAR_INSET}px solid transparent;
    /* Compensate for the transparent border so all four inner corners have the same radius. */
    border-radius: ${TAB_THUMB_RADIUS}px /
      ${TAB_THUMB_TOP_RADIUS}px ${TAB_THUMB_TOP_RADIUS}px ${TAB_THUMB_RADIUS}px ${TAB_THUMB_RADIUS}px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background-color: var(--app-scrollbar-thumb-hover);
  }
`;

const TabsTopScrollInner = styled.div`
  height: 1px;
  min-height: 1px;
`;

const TabsContainer = styled.div`
  width: 100%;
  min-width: 0;
  display: flex;
  align-items: center;
  position: relative;
  margin-top: ${TAB_STRIP_TOP_MARGIN}px;
  padding-top: ${TAB_STRIP_TOP_PADDING}px;
  padding-bottom: ${TAB_STRIP_BOTTOM_PADDING}px;
`;

const TabsWrapper = styled.div<{ $endPadding: number; $overflowInset: number }>`
  position: relative;
  width: auto;
  min-width: 0;
  flex: 1 1 auto;
  height: ${TAB_STRIP_HEIGHT}px;
  display: flex;
  align-items: center;
  gap: 0;
  padding: 0 ${({ $endPadding }) => $endPadding}px 0 ${TAB_STRIP_START_PADDING}px;
  /* Even an empty clip creates a backdrop root. Only clip if tabs run under More. */
  clip-path: ${({ $overflowInset }) => $overflowInset ? `inset(0 ${$overflowInset}px 0 0)` : 'none'};
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
`;

const TabScrollFade = styled.div<{ $edge: 'left' | 'right'; $overflowInset: number }>`
  position: absolute;
  top: ${TAB_STRIP_TOP_PADDING}px;
  bottom: ${TAB_STRIP_BOTTOM_PADDING}px;
  ${({ $edge, $overflowInset }) => $edge === 'left' ? 'left: 0;' : `right: ${$overflowInset}px;`}
  width: min(${TAB_SCROLL_FADE_WIDTH}px, calc((100% - ${({ $overflowInset }) => $overflowInset}px) / 2));
  z-index: 4;
  pointer-events: none;
  background: linear-gradient(
    to ${({ $edge }) => $edge},
    transparent 48%,
    color-mix(in srgb, var(--file-tabs-bg) 43%, transparent) 83%,
    var(--file-tabs-bg)
  );
`;

const TAB_SCROLL_BLUR_LAYERS = [
  { radius: 2, stops: [[0.06, 0], [0.26, 0.18], [0.62, 0.72], [1, 1]] },
  { radius: 6, stops: [[0.34, 0], [0.52, 0.16], [0.78, 0.72], [1, 1]] },
] as const;

function tabBlurMaskImage(
  stops: readonly (readonly [position: number, opacity: number])[],
  viewportWidth: number,
  overflowInset: number,
  hiddenAtLeft: boolean,
  hiddenAtRight: boolean,
) {
  const contentWidth = viewportWidth - overflowInset;
  const fadeWidth = Math.min(TAB_SCROLL_FADE_WIDTH, contentWidth / 2);
  const left = hiddenAtLeft
    ? [...stops].reverse().map(([position, opacity]) => [(1 - position) * fadeWidth, opacity])
    : [];
  const right = hiddenAtRight
    ? stops.map(([position, opacity]) => [contentWidth - (1 - position) * fadeWidth, opacity])
    : [];
  const gradient = [...left, ...right].map(([x, opacity]) => (
    `<stop offset="${x / viewportWidth}" stop-opacity="${opacity}"/>`
  )).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${viewportWidth}" height="${TAB_STRIP_HEIGHT}"><defs><linearGradient id="fade">${gradient}</linearGradient></defs><rect width="100%" height="100%" fill="url(#fade)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function TabScrollBlurFilter({ id, masks }: { id: string; masks: string[] }) {
  return (
    <svg aria-hidden="true" width="0" height="0" style={{ position: 'absolute' }}>
      <filter id={id} x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
        {/* Blend the rendered tabs directly so the compositor cannot clip a backdrop to a rectangle. */}
        {TAB_SCROLL_BLUR_LAYERS.map(({ radius }, index) => {
          const previous = index === 0 ? 'SourceGraphic' : `blend-${index - 1}`;
          return (
            <React.Fragment key={radius}>
              <feImage href={masks[index]} preserveAspectRatio="none" result={`mask-${index}`} />
              <feGaussianBlur in="SourceGraphic" stdDeviation={radius} result={`blur-${index}`} />
              <feComposite in={`blur-${index}`} in2={`mask-${index}`} operator="in" result={`blurred-${index}`} />
              <feComposite in={previous} in2={`mask-${index}`} operator="out" result={`remaining-${index}`} />
              {/* The two copies already carry complementary alpha weights. */}
              <feComposite in={`blurred-${index}`} in2={`remaining-${index}`} operator="arithmetic" k2={1} k3={1} result={`blend-${index}`} />
            </React.Fragment>
          );
        })}
      </filter>
    </svg>
  );
}

const Name = styled.span`
  min-width: 0;
  flex: 1;
  font-size: ${TAB_NAME_FONT_SIZE}px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
`;

// A split has one activation target for keyboard and dragging; the two
// independently focusable close buttons sit above it next to their labels.
const SplitTabActivator = styled.button`
  position: absolute;
  inset: 0;
  border: 0;
  border-radius: inherit;
  padding: 0;
  background: transparent;
  cursor: inherit;
  ${focusVisibleStyles}
  &:focus-visible { outline-offset: -2px; }
`;

const SplitTabSeparator = styled.span`
  flex: 0 0 1px;
  height: 14px;
  background: var(--app-border-strong);
`;

const CloseButton = styled.button`
  position: relative;
  flex-shrink: 0;
  width: ${TAB_CLOSE_SIZE}px;
  height: ${TAB_CLOSE_SIZE}px;
  border-radius: var(--app-radius-medium);
  border: none;
  background: transparent;
  color: var(--app-text-muted);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  opacity: 0;
  pointer-events: none;
  /* Keep the visibility fade while OutlineIcon disables color transitions. */
  && {
    transition: opacity 0.15s ease;
  }

  &:hover:not(:disabled),
  &:focus-visible {
    color: var(--app-text);
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
  }

  ${focusVisibleStyles}
`;

function TabCloseControl({ label, onClose, disabled }: { label: string; onClose: () => void; disabled: boolean }) {
  return (
    <CloseButton
      type="button" disabled={disabled} aria-label={label} title={label}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => {
        event.stopPropagation();
        onClose();
      }}
    >
      <OutlineIcon name="close" variant="rounded" inheritColor />
    </CloseButton>
  );
}

function SplitTabContents({ members: [left, right], title, disabled }: {
  members: readonly [SplitTabMember, SplitTabMember];
  title: string;
  disabled: boolean;
}) {
  return <>
    <SplitTabActivator type="button" disabled={disabled} aria-label={title} />
    {left.icon}<Name data-file-tab-name>{left.title}</Name>
    <TabCloseControl label={left.closeLabel} onClose={left.onClose} disabled={disabled} />
    <SplitTabSeparator aria-hidden="true" />
    {right.icon}<Name data-file-tab-name>{right.title}</Name>
    <TabCloseControl label={right.closeLabel} onClose={right.onClose} disabled={disabled} />
  </>;
}

const TabButton = styled.div<{
  $external?: boolean;
  $active: boolean;
  $suspendHover?: boolean;
  $closing?: boolean;
}>`
  --file-tab-accent: ${({ $external }) => ($external ? '#ed8b24' : 'var(--app-accent)')};
  ${fileTabSurface}
  box-sizing: border-box;
  height: ${TAB_STRIP_HEIGHT}px;
  width: max-content;
  max-width: ${TAB_MAX_WIDTH}px;
  min-width: ${TAB_MIN_WIDTH}px;
  flex: 0 0 auto;
  interpolate-size: allow-keywords;
  display: inline-flex;
  align-items: center;
  gap: ${TAB_CONTENT_GAP}px;
  border: 0;
  padding: 0 ${TAB_HORIZONTAL_PADDING}px;
  margin-right: ${TAB_OVERFLOW_GAP}px;
  cursor: pointer;
  overflow: hidden;
  transition:
    width ${TAB_CLOSE_COLLAPSE_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
    min-width ${TAB_CLOSE_COLLAPSE_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
    padding ${TAB_CLOSE_COLLAPSE_MS}ms cubic-bezier(0.22, 1, 0.36, 1),
    margin-right ${({ $closing }) => ($closing ? TAB_CLOSE_COLLAPSE_MS : 0)}ms cubic-bezier(0.22, 1, 0.36, 1),
    color 0.15s ease,
    background-color 0.15s ease,
    opacity ${({ $closing }) => ($closing ? '0.15s' : '0s')} ease;
  user-select: none;
  position: relative;

  &[role='group'] {
    max-width: min(100%, ${TAB_MAX_WIDTH}px);
  }

  /* Cap the intrinsic flex basis, including for unusually long names. */
  & > ${Name} {
    flex-basis: auto;
    max-width: ${TAB_NAME_MAX_WIDTH}px;
  }

  ${({ $active, $closing, $suspendHover }) => $closing ? '' : `
    ${$active ? `& > ${CloseButton},` : ''}
    ${$suspendHover ? '' : `&:hover > ${CloseButton},`}
    &:focus-within > ${CloseButton} {
      opacity: 1;
      pointer-events: auto;
    }
  `}

  ${focusVisibleStyles}

  ${({ $closing }) => $closing ? `
    width: 0;
    min-width: 0;
    padding-left: 0;
    padding-right: 0;
    opacity: 0;
    margin-right: 0;
    pointer-events: none;
  ` : ''}

  &:last-child {
    margin-right: 0;
  }
`;

const TabIconSlot = styled.span<{ $compact?: boolean }>`
  ${fileNodeIconStyles}
  flex-shrink: 0;
  width: var(--tree-node-icon-size);
  height: var(--tree-node-icon-size);
  display: inline-flex;
  align-items: center;
  justify-content: center;

  ${({ $compact }) => $compact ? `
    width: auto;
    padding-inline-end: 1px;
  ` : ''}
`;

const TabSlot = styled.div`
  flex: 0 0 auto;
  min-width: ${TAB_MIN_WIDTH}px;
  max-width: ${TAB_MAX_WIDTH}px;
  height: ${TAB_STRIP_HEIGHT}px;
  margin-right: ${TAB_OVERFLOW_GAP}px;
  border-radius: var(--app-radius-medium);
  background-color: var(--app-hover-bg);
  pointer-events: none;

  &:last-child {
    margin-right: 0;
  }
`;

const DragGhost = styled(TabButton)`
  /* Even an unselected tab needs a surface while it floats over other windows. */
  --file-tab-opacity: var(--app-file-tab-opacity, 85%);
  text-shadow: none;
  filter: none;
  -webkit-text-stroke: 0;
  position: fixed;
  left: 0;
  top: 0;
  pointer-events: none;
  z-index: 9999;
  margin-right: 0;
  transition: none;
  transform-origin: left top;
  will-change: transform;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
`;

function normalizeTabTypeForIcon(tabTypeLabel: string): string {
  return String(tabTypeLabel || '')
    .trim()
    .toUpperCase()
    .replace(/_/g, '-')
    .replace(/\s+/g, '-');
}

function getFileExtFromTab(tab: FileViewerTab): string {
  const fileName = String(tab.fileName || '').trim();
  const match = /\.([^.\\/]+)$/.exec(fileName);
  return match?.[1] ?? '';
}

function getBuiltInTypeFromTab(tab: FileViewerTab): 'ASMR' | 'COMIC' | 'VIDEO' | 'AUDIO' | 'GALLERY' | null {
  const label = normalizeTabTypeForIcon(getTabTypeLabel(tab));
  if (label.startsWith('ASMR')) return 'ASMR';
  if (label.startsWith('COMIC')) return 'COMIC';
  if (label.startsWith('VIDEO')) return 'VIDEO';
  if (label.startsWith('AUDIO')) return 'AUDIO';
  if (label.startsWith('GALLERY')) return 'GALLERY';
  if (tab.fileType === 'asmr' || tab.fileType === 'asmr_archive') return 'ASMR';
  if (tab.fileType === 'comic' || tab.fileType === 'comic_archive') return 'COMIC';
  if (tab.fileType === 'gallery' || tab.fileType === 'gallery_archive') return 'GALLERY';
  if (tab.fileType === 'video_archive') return 'VIDEO';
  if (tab.fileType === 'audio_archive') return 'AUDIO';
  return null;
}

function isDirectoryLikeTab(tab: FileViewerTab): boolean {
  return (
    tab.fileType === 'asmr'
    || tab.fileType === 'comic'
    || tab.fileType === 'gallery'
    || tab.fileType === 'asmr_archive'
    || tab.fileType === 'comic_archive'
    || tab.fileType === 'video_archive'
    || tab.fileType === 'audio_archive'
    || tab.fileType === 'gallery_archive'
    || (tab.fileType === 'video' && normalizeTabTypeForIcon(getTabTypeLabel(tab)) === 'VIDEO')
  );
}

function getFileTabIcon(tab: FileViewerTab, t: Translate): React.ReactNode {
  if (tab.fileUrl.startsWith(LOCAL_PREVIEW_PREFIX)) {
    const ext = getFileExtFromTab(tab);
    const icon = getFileNodeIcon(ext, ext ? undefined : tab.fileName ?? undefined);
    return React.isValidElement<{ alt?: string }>(icon) && icon.props.alt === 'file'
      ? <FileQuestion size={FILE_NODE_ICON_SLOT_SIZE} strokeWidth={1.5} aria-label={t('shell.workspace.unknownFileType')} /> : icon;
  }
  if (isDirectoryLikeTab(tab)) {
    const builtInType = getBuiltInTypeFromTab(tab);
    const archiveMode = tab.fileType?.endsWith('_archive') ? 1 : 0;
    return getDirectoryBuiltInIcon(builtInType ?? 'DEF', archiveMode, false) ?? getFileNodeIcon();
  }
  return getFileNodeIcon(getFileExtFromTab(tab), tab.fileName ?? undefined, {
    previewKind: (
      tab.fileType === 'image'
      || tab.fileType === 'video'
      || tab.fileType === 'audio'
      || tab.fileType === 'pdf'
      || tab.fileType === 'text'
      || tab.fileType === 'other'
    ) ? tab.fileType : null,
  });
}

export function FileTabIcon({ tab, showTooltip = true }: { tab: FileViewerTab; showTooltip?: boolean }) {
  const { t } = useI18n();
  return (
    <TabIconSlot title={showTooltip ? getTabTypeLabel(tab) : undefined}>
      {getFileTabIcon(tab, t)}
    </TabIconSlot>
  );
}

export function ExtraTabIcon({ tab, showTooltip = true }: { tab: FileTabsBarExtraTab; showTooltip?: boolean }) {
  const { t } = useI18n();
  if (tab.splitMembers) return <>{tab.splitMembers[0].icon}</>;
  if (tab.icon === null) return null;
  const hasCustomIcon = tab.icon != null;
  return (
    <TabIconSlot
      $compact={hasCustomIcon && tab.compactIcon}
      title={showTooltip && !hasCustomIcon ? t('shell.workspace.systemTab') : undefined}
      aria-hidden={hasCustomIcon || undefined}
    >
      {tab.icon ?? getFileNodeIcon('env', '.env')}
    </TabIconSlot>
  );
}

const OverflowSlot = styled.div`
  position: absolute;
  right: 0;
  top: 0;
  z-index: 5;
  height: 33px;
  width: ${TAB_OVERFLOW_BUTTON_WIDTH}px;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
`;

const OverflowTrigger = styled.button<{ $open: boolean; $disabled: boolean }>`
  width: 24px;
  height: 24px;
  border: 0;
  border-radius: var(--app-radius-medium);
  padding: 0;
  background: transparent;
  color: ${({ $disabled }) => ($disabled ? 'var(--app-text-disabled)' : 'var(--app-text-muted)')};
  cursor: ${({ $disabled }) => ($disabled ? 'default' : 'pointer')};
  display: inline-flex;
  align-items: center;
  justify-content: center;
  pointer-events: auto;

  &:hover {
    background: ${({ $disabled }) => ($disabled ? 'transparent' : 'var(--app-bg-elevated)')};
    color: ${({ $disabled }) => ($disabled ? 'var(--app-text-disabled)' : 'var(--app-text)')};
  }
`;

const OverflowMenu = styled.div`
  ${workspaceScrollbarStyles}
  position: absolute;
  top: calc(100% - 2px);
  right: 0;
  width: 260px;
  max-height: 280px;
  overflow: auto;
  z-index: 40;
  padding: 5px;
  border-radius: 8px;
  border: 1px solid var(--app-border);
  background: var(--app-bg-popover);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
  pointer-events: auto;
`;

const OverflowMenuItem = styled.button<{ $active: boolean }>`
  width: 100%;
  border: 1px solid ${({ $active }) => ($active ? 'var(--semi-color-primary)' : 'transparent')};
  background: ${({ $active }) => ($active ? 'var(--app-control-selected-bg)' : 'transparent')};
  border-radius: 6px;
  padding: 5px 7px;
  margin: 0;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--app-text);

  &:hover {
    border-color: var(--semi-color-primary);
    background: color-mix(in srgb, var(--semi-color-primary) 8%, transparent);
  }
`;

function getTabTypeLabel(tab: FileViewerTab) {
  if (tab.tabTypeLabel && tab.tabTypeLabel.trim()) {
    const normalized = tab.tabTypeLabel.trim().toUpperCase();
    if (
      normalized === 'VIDEO-ARCHIVE'
      || normalized === 'VIDEO ARC'
      || normalized === 'VIDEO-ARC'
      || normalized === 'VIDEO_ARCHIVE'
    ) {
      return 'VIDEO-A';
    }
    if (
      normalized === 'ASMR-ARCHIVE'
      || normalized === 'ASMR ARC'
      || normalized === 'ASMR-ARC'
      || normalized === 'ASMR_ARCHIVE'
    ) {
      return 'ASMR-A';
    }
    if (
      normalized === 'COMIC-ARCHIVE'
      || normalized === 'COMIC ARC'
      || normalized === 'COMIC-ARC'
      || normalized === 'COMIC_ARCHIVE'
    ) {
      return 'COMIC-A';
    }
    if (
      normalized === 'AUDIO-ARCHIVE'
      || normalized === 'AUDIO ARC'
      || normalized === 'AUDIO-ARC'
      || normalized === 'AUDIO_ARCHIVE'
    ) {
      return 'AUDIO-A';
    }
    if (
      normalized === 'GALLERY-ARCHIVE'
      || normalized === 'GALLERY ARC'
      || normalized === 'GALLERY-ARC'
      || normalized === 'GALLERY_ARCHIVE'
    ) {
      return 'GALLERY-A';
    }
    return normalized;
  }
  const fileType = tab.fileType;
  if (fileType === 'image') return 'IMG';
  if (fileType === 'audio') return 'MP3';
  if (fileType === 'video') return 'MP4';
  if (fileType === 'pdf') return 'PDF';
  if (fileType === 'comic') return 'COMIC';
  if (fileType === 'gallery') return 'GALLERY';
  if (fileType === 'asmr') return 'ASMR';
  if (fileType === 'video_archive') return 'VIDEO-A';
  if (fileType === 'asmr_archive') return 'ASMR-A';
  if (fileType === 'comic_archive') return 'COMIC-A';
  if (fileType === 'audio_archive') return 'AUDIO-A';
  if (fileType === 'gallery_archive') return 'GALLERY-A';
  return 'FILE';
}

function formatBytes(bytes: number, t: Translate) {
  if (!Number.isFinite(bytes) || bytes <= 0) return t('shell.workspace.unknownMemory');
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(2)} GB`;
  if (bytes >= mb) return `${(bytes / mb).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / kb))} KB`;
}

function areSameStringArray(left: string[], right: string[]) {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

let uaMemoryProbeAvailable: boolean | null = null;

async function estimateRendererMemoryBytes(): Promise<number | null> {
  const perf = performance as Performance & {
    memory?: { usedJSHeapSize?: number };
    measureUserAgentSpecificMemory?: () => Promise<{ bytes?: number }>;
  };
  const uaMemoryProbe = perf.measureUserAgentSpecificMemory;
  const canUseUaMemoryProbe = (
    uaMemoryProbeAvailable !== false
    && typeof uaMemoryProbe === 'function'
  );
  if (canUseUaMemoryProbe) {
    try {
      const result = await uaMemoryProbe();
      if (typeof result?.bytes === 'number' && Number.isFinite(result.bytes) && result.bytes > 0) {
        uaMemoryProbeAvailable = true;
        return result.bytes;
      }
    } catch {
      // 忽略不支持或权限受限的浏览器实现，回退到 JS Heap 估算
      uaMemoryProbeAvailable = false;
    }
  }
  const usedHeap = perf.memory?.usedJSHeapSize;
  if (typeof usedHeap === 'number' && Number.isFinite(usedHeap) && usedHeap > 0) {
    return usedHeap;
  }
  return null;
}

function resolveFallbackTabMemoryBytes(tab: FileViewerTab): number {
  const key = String(tab.fileType ?? 'other');
  return TAB_MEMORY_FALLBACK_BY_TYPE[key] ?? TAB_MEMORY_FALLBACK_BY_TYPE.other;
}

const FileTabsBar: React.FC<FileTabsBarProps> = ({
  tabs,
  activeTabId,
  onActivate,
  onClose,
  onContextMenu,
  onReorder,
  onItemReorder,
  onWorkspaceTabPointerDown,
  itemOrder,
  extraTabs = [],
}) => {
  const { t } = useI18n();
  const [scrollIndicators, setScrollIndicators] = React.useState({
    width: 0,
    viewportWidth: 0,
    hasOverflow: false,
    hiddenAtLeft: false,
    hiddenAtRight: false,
  });
  const { width: tabsScrollWidth, viewportWidth, hasOverflow: hasHorizontalOverflow, hiddenAtLeft, hiddenAtRight } = scrollIndicators;
  const scrollBlurId = React.useId();
  const [overflowMenuTabIds, setOverflowMenuTabIds] = React.useState<string[]>([]);
  const [overflowMenuOpen, setOverflowMenuOpen] = React.useState(false);
  const [closingItemSnapshots, setClosingItemSnapshots] = React.useState<Map<string, ClosingTabSnapshot>>(
    () => new Map(),
  );
  const topScrollRef = React.useRef<HTMLDivElement | null>(null);
  const lastProgrammaticTopScroll = React.useRef<number | null>(null);
  const tabsWrapperRef = React.useRef<HTMLDivElement | null>(null);
  const overflowMenuRef = React.useRef<HTMLDivElement | null>(null);
  const overflowTriggerRef = React.useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = React.useRef<Map<string, number>>(new Map());
  const tabButtonRefMap = React.useRef(new Map<string, HTMLDivElement>());
  const tabSampleTimerRef = React.useRef<number | null>(null);
  const hoverTabIdRef = React.useRef<string | null>(null);
  const samplingTabIdRef = React.useRef<string | null>(null);
  const activeTabIdRef = React.useRef<string | null>(activeTabId);
  const tabMemorySamplesRef = React.useRef<Record<string, { bytes: number; sampledAt: number }>>({});
  const lastMemoryAttemptAtRef = React.useRef(0);
  const [tabMemorySamples, setTabMemorySamples] = React.useState<Record<string, { bytes: number; sampledAt: number }>>(
    {},
  );
  const baseTabItems = React.useMemo<FileTabsBarItem[]>(() => [
    ...tabs.map(tab => ({ id: tab.id, kind: 'file' as const, tab })),
    ...extraTabs.map(tab => ({ id: tab.id, kind: 'extra' as const, tab })),
  ], [extraTabs, tabs]);
  const tabItems = React.useMemo<FileTabsBarItem[]>(() => {
    if (!itemOrder?.length) {
      return baseTabItems;
    }
    const itemMap = new Map(baseTabItems.map(item => [item.id, item]));
    const usedIds = new Set<string>();
    const orderedItems = itemOrder
      .map((itemId) => {
        const item = itemMap.get(itemId);
        if (!item) return null;
        usedIds.add(itemId);
        return item;
      })
      .filter((item): item is FileTabsBarItem => Boolean(item));
    return [
      ...orderedItems,
      ...baseTabItems.filter(item => !usedIds.has(item.id)),
    ];
  }, [baseTabItems, itemOrder]);
  const activeExtraTab = React.useMemo(() => (
    extraTabs.find(tab => tab.active)
  ), [extraTabs]);
  const activeScrollTargetId = activeTabId ?? activeExtraTab?.id ?? null;
  const activeExtraTabTitle = activeTabId === null ? activeExtraTab?.title : undefined;
  const overflowInset = tabItems.length > 1 ? TAB_OVERFLOW_BUTTON_WIDTH : 0;
  const tabEndPadding = overflowInset ? overflowInset + 5 : TAB_STRIP_START_PADDING;
  const blurMasks = React.useMemo(() => {
    if ((!hiddenAtLeft && !hiddenAtRight) || viewportWidth <= overflowInset) return null;
    return TAB_SCROLL_BLUR_LAYERS.map(({ stops }) => (
      tabBlurMaskImage(stops, viewportWidth, overflowInset, hiddenAtLeft, hiddenAtRight)
    ));
  }, [hiddenAtLeft, hiddenAtRight, overflowInset, viewportWidth]);
  const tabItemIds = React.useMemo(() => tabItems.map(item => item.id), [tabItems]);
  const liveTabItemIds = React.useMemo(() => new Set(tabItemIds), [tabItemIds]);
  const commitTabDrop = React.useCallback((tabId: string, target: FileTabDropTarget) => {
    const next = moveFileTab(tabItems, tabId, target);
    if (next === tabItems) return;
    onItemReorder?.(tabId, target.tabId, target.position);
    if (!onReorder) return;
    const fileOrder = next.filter(item => item.kind === 'file');
    const fileIndex = fileOrder.findIndex(item => item.id === tabId);
    if (fileIndex === -1 || tabs[fileIndex]?.id === tabId) return;
    const neighbor = fileIndex > 0 ? fileOrder[fileIndex - 1] : fileOrder[1];
    if (neighbor) onReorder(tabId, neighbor.id, fileIndex > 0 ? 'after' : 'before');
  }, [onItemReorder, onReorder, tabItems, tabs]);
  const { preview: dragPreview, liftRef, onPointerDown: handleTabPointerDown, ignoreMouseClickRef } = useFileTabDrag({
    itemIds: tabItemIds,
    wrapperRef: tabsWrapperRef,
    tabElements: tabButtonRefMap.current,
    tabGap: TAB_OVERFLOW_GAP,
    overflowInset,
    onDrop: commitTabDrop,
  });
  const [hoverHintsSuspended, setHoverHintsSuspended] = React.useState(false);
  const showHoverHints = !hoverHintsSuspended && !dragPreview;
  const exitingItemIds = React.useMemo(() => {
    const ids = new Set<string>();
    closingItemSnapshots.forEach((_, itemId) => {
      if (!liveTabItemIds.has(itemId)) {
        ids.add(itemId);
      }
    });
    return ids;
  }, [closingItemSnapshots, liveTabItemIds]);
  const previewTabId = dragPreview?.tabId;
  const previewTarget = dragPreview?.target ?? null;
  const renderedTabItems = React.useMemo(() => {
    const ordered = previewTabId ? moveFileTab(tabItems, previewTabId, previewTarget) : tabItems;
    const exitingSnapshots = Array.from(closingItemSnapshots.values())
      .filter(snapshot => !liveTabItemIds.has(snapshot.item.id))
      .sort((left, right) => left.index - right.index);
    if (exitingSnapshots.length === 0) {
      return ordered;
    }

    const nextItems = [...ordered];
    exitingSnapshots.forEach((snapshot) => {
      const insertAt = Math.min(Math.max(snapshot.index, 0), nextItems.length);
      nextItems.splice(insertAt, 0, snapshot.item);
    });
    return nextItems;
  }, [closingItemSnapshots, liveTabItemIds, previewTabId, previewTarget, tabItems]);
  const hasRenderedTabs = renderedTabItems.length > 0;

  const syncTopScroll = React.useCallback((left: number) => {
    const topScroll = topScrollRef.current;
    if (!topScroll || Math.abs(topScroll.scrollLeft - left) <= 1) return;
    topScroll.scrollLeft = left;
    lastProgrammaticTopScroll.current = topScroll.scrollLeft;
  }, []);

  const updateScrollIndicators = React.useCallback(() => {
    const wrapper = tabsWrapperRef.current;
    if (!wrapper) return;
    const { scrollWidth, clientWidth, scrollLeft } = wrapper;
    const hasOverflow = scrollWidth - clientWidth > 1;
    // The end padding can still scroll after the last tab is fully visible.
    const visibleRight = scrollLeft + clientWidth - overflowInset;
    const hiddenAtLeft = hasOverflow && scrollLeft > TAB_STRIP_START_PADDING + 1;
    const hiddenAtRight = hasOverflow && scrollWidth - tabEndPadding > visibleRight + 1;
    setScrollIndicators(prev => (
      prev.width === scrollWidth && prev.viewportWidth === clientWidth && prev.hasOverflow === hasOverflow
        && prev.hiddenAtLeft === hiddenAtLeft && prev.hiddenAtRight === hiddenAtRight
        ? prev
        : { width: scrollWidth, viewportWidth: clientWidth, hasOverflow, hiddenAtLeft, hiddenAtRight }
    ));
    syncTopScroll(scrollLeft);
  }, [overflowInset, syncTopScroll, tabEndPadding]);

  const collectHiddenTabIds = React.useCallback(() => {
    const wrapper = tabsWrapperRef.current;
    if (!wrapper || tabItems.length === 0) {
      return [] as string[];
    }
    if (wrapper.scrollWidth - wrapper.clientWidth <= 1) {
      return [] as string[];
    }
    const leftBound = wrapper.scrollLeft + 1;
    const rightBound = wrapper.scrollLeft + wrapper.clientWidth - overflowInset - 1;
    return tabItems
      .map((tabItem) => {
        const el = tabButtonRefMap.current.get(tabItem.id);
        if (!el) return tabItem.id;
        const tabLeft = el.offsetLeft;
        const tabRight = tabLeft + el.offsetWidth;
        return tabLeft < leftBound || tabRight > rightBound ? tabItem.id : null;
      })
      .filter((value): value is string => Boolean(value));
  }, [overflowInset, tabItems]);

  const refreshOverflowMenuTabIds = React.useCallback(() => {
    const nextTabIds = collectHiddenTabIds();
    setOverflowMenuTabIds((prev) => (areSameStringArray(prev, nextTabIds) ? prev : nextTabIds));
  }, [collectHiddenTabIds]);

  React.useEffect(() => {
    activeTabIdRef.current = activeTabId;
  }, [activeTabId]);

  React.useLayoutEffect(() => {
    updateScrollIndicators();
  }, [renderedTabItems, updateScrollIndicators]);

  React.useEffect(() => {
    if (!hasRenderedTabs) return undefined;
    const wrapper = tabsWrapperRef.current;
    if (!wrapper) return undefined;
    const observer = new ResizeObserver(updateScrollIndicators);
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [hasRenderedTabs, updateScrollIndicators]);

  React.useEffect(() => {
    const host = tabsWrapperRef.current?.ownerDocument?.defaultView ?? window;
    host.addEventListener('resize', updateScrollIndicators);
    return () => host.removeEventListener('resize', updateScrollIndicators);
  }, [updateScrollIndicators]);

  React.useEffect(() => {
    if (!hasRenderedTabs) return undefined;
    const wrapper = tabsWrapperRef.current;
    if (!wrapper) return undefined;
    const onScroll = () => {
      updateScrollIndicators();
      if (overflowMenuOpen) {
        refreshOverflowMenuTabIds();
      }
    };
    wrapper.addEventListener('scroll', onScroll, { passive: true });
    return () => wrapper.removeEventListener('scroll', onScroll);
  }, [hasRenderedTabs, overflowMenuOpen, refreshOverflowMenuTabIds, updateScrollIndicators]);

  React.useEffect(() => {
    if (!hasRenderedTabs) return undefined;
    const wrapper = tabsWrapperRef.current;
    if (!wrapper) return undefined;
    const onWheel = (event: WheelEvent) => {
      if (!event.shiftKey) return;
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!Number.isFinite(delta) || Math.abs(delta) < 0.1) return;
      event.preventDefault();
      wrapper.scrollLeft += delta;
      syncTopScroll(wrapper.scrollLeft);
    };
    wrapper.addEventListener('wheel', onWheel, { passive: false });
    return () => wrapper.removeEventListener('wheel', onWheel);
  }, [hasRenderedTabs, syncTopScroll]);

  React.useEffect(() => {
    if (!activeScrollTargetId) return;
    const wrapper = tabsWrapperRef.current;
    if (!wrapper) return;
    const rafId = window.requestAnimationFrame(() => {
      const activeEl = tabButtonRefMap.current.get(activeScrollTargetId);
      if (!activeEl) return;
      const targetLeft = activeEl.offsetLeft;
      const targetWidth = activeEl.offsetWidth;
      const targetRight = targetLeft + targetWidth;
      const visibleWidth = Math.max(0, wrapper.clientWidth - overflowInset);
      const viewLeft = wrapper.scrollLeft;
      if (targetLeft < viewLeft || targetWidth > visibleWidth) {
        wrapper.scrollTo({
          left: targetLeft,
          behavior: 'smooth',
        });
      } else if (targetRight > viewLeft + visibleWidth) {
        wrapper.scrollTo({
          left: targetRight - visibleWidth,
          behavior: 'smooth',
        });
      }
      updateScrollIndicators();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [activeExtraTabTitle, activeScrollTargetId, overflowInset, tabItems.length, updateScrollIndicators]);

  const overflowItems = React.useMemo(() => {
    if (overflowMenuTabIds.length === 0) return [] as FileTabsBarItem[];
    const tabMap = new Map(tabs.map(tab => [tab.id, tab]));
    const extraTabMap = new Map(extraTabs.map(tab => [tab.id, tab]));
    return overflowMenuTabIds
      .map((tabId) => {
        const fileTab = tabMap.get(tabId);
        if (fileTab) {
          return { id: tabId, kind: 'file' as const, tab: fileTab };
        }
        const extraTab = extraTabMap.get(tabId);
        if (extraTab) {
          return { id: tabId, kind: 'extra' as const, tab: extraTab };
        }
        return null;
      })
      .filter((tab): tab is FileTabsBarItem => Boolean(tab));
  }, [extraTabs, overflowMenuTabIds, tabs]);

  React.useEffect(() => {
    if (!hasHorizontalOverflow && overflowMenuOpen) {
      setOverflowMenuOpen(false);
      setOverflowMenuTabIds([]);
    }
  }, [hasHorizontalOverflow, overflowMenuOpen]);

  React.useEffect(() => {
    if (!overflowMenuOpen) return;
    refreshOverflowMenuTabIds();
  }, [activeScrollTargetId, overflowMenuOpen, refreshOverflowMenuTabIds, tabItems.length]);

  React.useEffect(() => {
    if (!overflowMenuOpen) {
      return undefined;
    }
    const onClickOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (overflowMenuRef.current?.contains(target)) return;
      if (overflowTriggerRef.current?.contains(target)) return;
      setOverflowMenuOpen(false);
    };
    const host = tabsWrapperRef.current?.ownerDocument?.defaultView ?? window;
    host.addEventListener('mousedown', onClickOutside);
    return () => host.removeEventListener('mousedown', onClickOutside);
  }, [overflowMenuOpen]);

  const requestCloseItem = React.useCallback((itemId: string, closeItem: () => void) => {
    if (closeTimerRef.current.has(itemId)) {
      return;
    }
    const closingIndex = tabItems.findIndex(item => item.id === itemId);
    const closingItem = closingIndex >= 0 ? tabItems[closingIndex] : null;
    if (!closingItem) {
      closeItem();
      return;
    }
    setClosingItemSnapshots((prev) => {
      if (prev.has(itemId)) {
        return prev;
      }
      const next = new Map(prev);
      next.set(itemId, {
        item: closingItem,
        index: closingIndex,
      });
      return next;
    });
    closeItem();
    const timer = window.setTimeout(() => {
      closeTimerRef.current.delete(itemId);
      setClosingItemSnapshots((prev) => {
        if (!prev.has(itemId)) {
          return prev;
        }
        const next = new Map(prev);
        next.delete(itemId);
        return next;
      });
    }, TAB_CLOSE_REMOVE_DELAY_MS);
    closeTimerRef.current.set(itemId, timer);
  }, [tabItems]);

  React.useEffect(() => {
    const liveItemIds = new Set(tabItems.map(item => item.id));
    closeTimerRef.current.forEach((timer, itemId) => {
      if (!liveItemIds.has(itemId)) {
        return;
      }
      window.clearTimeout(timer);
      closeTimerRef.current.delete(itemId);
    });
    setClosingItemSnapshots((prev) => {
      let changed = false;
      const next = new Map(prev);
      prev.forEach((_, itemId) => {
        if (liveItemIds.has(itemId)) {
          changed = true;
          next.delete(itemId);
        }
      });
      return changed ? next : prev;
    });
  }, [tabItems]);

  React.useEffect(() => () => {
    closeTimerRef.current.forEach(timer => window.clearTimeout(timer));
    closeTimerRef.current.clear();
  }, []);

  const clearTabSampleTimer = React.useCallback(() => {
    if (tabSampleTimerRef.current !== null) {
      window.clearTimeout(tabSampleTimerRef.current);
      tabSampleTimerRef.current = null;
    }
  }, []);

  const sampleTabMemory = React.useCallback(async (tabId: string) => {
    if (!tabId || activeTabIdRef.current !== tabId) {
      return;
    }
    if (samplingTabIdRef.current === tabId) {
      return;
    }
    const existing = tabMemorySamplesRef.current[tabId];
    if (
      existing
      && Date.now() - existing.sampledAt < TAB_MEMORY_MAX_STALE_MS
    ) {
      return;
    }
    const now = Date.now();
    if (now - lastMemoryAttemptAtRef.current < TAB_MEMORY_GLOBAL_COOLDOWN_MS) {
      return;
    }
    lastMemoryAttemptAtRef.current = now;
    samplingTabIdRef.current = tabId;
    try {
      const bytes = await estimateRendererMemoryBytes();
      if (!bytes || hoverTabIdRef.current !== tabId) {
        return;
      }
      const sampledAt = Date.now();
      setTabMemorySamples((prev) => {
        const next = {
          ...prev,
          [tabId]: { bytes, sampledAt },
        };
        tabMemorySamplesRef.current = next;
        return next;
      });
    } finally {
      if (samplingTabIdRef.current === tabId) {
        samplingTabIdRef.current = null;
      }
    }
  }, []);

  React.useEffect(() => {
    const validTabIds = new Set(tabs.map(tab => tab.id));
    setTabMemorySamples((prev) => {
      let changed = false;
      const next: Record<string, { bytes: number; sampledAt: number }> = {};
      Object.entries(prev).forEach(([tabId, value]) => {
        if (validTabIds.has(tabId)) {
          next[tabId] = value;
        } else {
          changed = true;
        }
      });
      tabMemorySamplesRef.current = changed ? next : prev;
      return changed ? next : prev;
    });
  }, [tabs]);

  React.useEffect(() => () => {
    clearTabSampleTimer();
  }, [clearTabSampleTimer]);

  const scheduleTabMemorySample = React.useCallback((tabId: string) => {
    if (!tabId || tabId !== activeTabIdRef.current) {
      return;
    }
    clearTabSampleTimer();
    tabSampleTimerRef.current = window.setTimeout(() => {
      tabSampleTimerRef.current = null;
      if (hoverTabIdRef.current !== tabId) {
        return;
      }
      void sampleTabMemory(tabId);
    }, TAB_MEMORY_SAMPLE_DELAY_MS);
  }, [clearTabSampleTimer, sampleTabMemory]);

  const handleTopScroll = React.useCallback(() => {
    const wrapper = tabsWrapperRef.current;
    const topScroll = topScrollRef.current;
    if (!wrapper || !topScroll) return;
    // A delayed echo must not rewind the strip by one auto-scroll frame.
    if (topScroll.scrollLeft === lastProgrammaticTopScroll.current) return;
    lastProgrammaticTopScroll.current = null;
    if (Math.abs(wrapper.scrollLeft - topScroll.scrollLeft) <= 1) return;
    wrapper.scrollLeft = topScroll.scrollLeft;
  }, []);

  const handleTabsContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!onContextMenu || (event.target !== event.currentTarget && event.target !== tabsWrapperRef.current)) return;
    event.preventDefault();
    if (dragPreview || tabItems.length === 0) return;
    // The closing item is pointer-transparent while its visual slot collapses.
    for (const id of exitingItemIds) {
      const rect = tabButtonRefMap.current.get(id)?.getBoundingClientRect();
      if (rect && event.clientX >= rect.left && event.clientX < rect.right
        && event.clientY >= rect.top && event.clientY < rect.bottom) return;
    }
    onContextMenu(event, null);
  };

  if (!hasRenderedTabs && !onWorkspaceTabPointerDown) return null;
  const draggingItem = dragPreview ? tabItems.find(item => item.id === dragPreview.tabId) : undefined;

  return (
    <>
      <TabsFrame className="file-tabs-bar">
        <TabsTopScroll
          ref={topScrollRef}
          className="tabs-top-scroll"
          $overflow={hasHorizontalOverflow}
          onScroll={handleTopScroll}
        >
          <TabsTopScrollInner style={{ width: `${Math.max(tabsScrollWidth, 0)}px` }} />
        </TabsTopScroll>
        <TabsContainer
          onContextMenu={handleTabsContextMenu}
        >
        {blurMasks && <TabScrollBlurFilter id={scrollBlurId} masks={blurMasks} />}
        <TabsWrapper
          ref={tabsWrapperRef}
          data-workspace-tab-rail={onWorkspaceTabPointerDown ? '' : undefined}
          $endPadding={tabEndPadding}
          $overflowInset={hasHorizontalOverflow ? overflowInset : 0}
          style={blurMasks ? { filter: `url("#${scrollBlurId}")` } : undefined}
        >
          {renderedTabItems.map((item) => {
            const isClosing = exitingItemIds.has(item.id);
            const setElement = (element: HTMLDivElement | null) => {
              if (element) tabButtonRefMap.current.set(item.id, element);
              else tabButtonRefMap.current.delete(item.id);
            };
            if (dragPreview?.tabId === item.id && !isClosing) {
              return (
                <TabSlot
                  key={item.id}
                  ref={setElement}
                  data-file-tab-id={item.id}
                  data-file-tab-slot={item.id}
                  aria-hidden="true"
                  style={{ width: dragPreview.width }}
                />
              );
            }
            const name = item.kind === 'file' ? getDisplayName(item.tab) : item.tab.title;
            const members = item.kind === 'extra' ? item.tab.splitMembers : undefined;
            const active = item.kind === 'file' ? item.id === activeTabId : item.tab.active;
            const local = item.kind === 'file' && item.tab.fileUrl.startsWith(LOCAL_PREVIEW_PREFIX);
            const memoryBytes = item.kind === 'file'
              ? tabMemorySamples[item.id]?.bytes ?? resolveFallbackTabMemoryBytes(item.tab)
              : null;
            const title = memoryBytes === null ? name : t('shell.workspace.tabMemory', { name, size: formatBytes(memoryBytes, t) });
            const activate = () => {
              if (isClosing) return;
              if (item.kind === 'file') onActivate(item.id);
              else item.tab.onActivate();
            };
            return (
              <TabButton
                key={item.id}
                ref={setElement}
                data-file-tab-id={item.id}
                data-workspace-tab-id={!isClosing && onWorkspaceTabPointerDown ? item.id : undefined}
                role={members ? 'group' : 'button'}
                aria-label={members ? name : undefined}
                tabIndex={members ? undefined : isClosing ? -1 : 0}
                $active={active}
                $external={local}
                $closing={isClosing}
                $suspendHover={Boolean(dragPreview)}
                title={showHoverHints && !isClosing ? title : undefined}
                onDragStart={(event) => event.preventDefault()}
                onContextMenu={(event) => {
                  if (!onContextMenu) return;
                  event.preventDefault();
                  event.stopPropagation();
                  if (!isClosing && !dragPreview) onContextMenu(event, item);
                }}
                onPointerDown={(event) => {
                  if (isClosing) return;
                  if (event.button === 0 && event.pointerType !== 'touch') {
                    hoverTabIdRef.current = null;
                    clearTabSampleTimer();
                    setHoverHintsSuspended(true);
                  }
                  if (onWorkspaceTabPointerDown) onWorkspaceTabPointerDown(event.nativeEvent, item.id);
                  else handleTabPointerDown(event, item.id);
                }}
                onPointerMove={(event) => {
                  // Releasing capture can cause a hover without moving the pointer.
                  if (!hoverHintsSuspended || dragPreview || event.buttons || (!event.movementX && !event.movementY)) return;
                  setHoverHintsSuspended(false);
                  if (item.kind === 'file') {
                    hoverTabIdRef.current = item.id;
                    scheduleTabMemorySample(item.id);
                  }
                }}
                onClick={(event) => {
                  if (event.detail !== 0) {
                    if (ignoreMouseClickRef.current) return;
                    setHoverHintsSuspended(false);
                  }
                  activate();
                }}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
                  event.preventDefault();
                  activate();
                }}
                onMouseEnter={() => {
                  if (!showHoverHints || item.kind !== 'file') return;
                  hoverTabIdRef.current = item.id;
                  scheduleTabMemorySample(item.id);
                }}
                onMouseLeave={() => {
                  if (hoverTabIdRef.current !== item.id) return;
                  hoverTabIdRef.current = null;
                  clearTabSampleTimer();
                }}
              >
                {members ? <SplitTabContents members={members} title={name} disabled={isClosing} /> : <>
                  {item.kind === 'file' ? <FileTabIcon tab={item.tab} showTooltip={showHoverHints} /> : <ExtraTabIcon tab={item.tab} showTooltip={showHoverHints} />}
                  <Name data-file-tab-name>{name}</Name>
                  <TabCloseControl label={t('common.closeTab')} disabled={isClosing}
                    onClose={() => requestCloseItem(item.id, item.kind === 'file' ? () => onClose(item.id) : item.tab.onClose)} />
                </>}
              </TabButton>
            );
          })}
        </TabsWrapper>
        {hiddenAtLeft && <TabScrollFade aria-hidden="true" data-tab-scroll-fade="left" $edge="left" $overflowInset={overflowInset} />}
        {hiddenAtRight && <TabScrollFade aria-hidden="true" data-tab-scroll-fade="right" $edge="right" $overflowInset={overflowInset} />}
        {tabItems.length > 1 ? (
          <OverflowSlot>
            <OverflowTrigger
              ref={overflowTriggerRef}
              type="button"
              $open={overflowMenuOpen}
              $disabled={!hasHorizontalOverflow}
              aria-label={t('common.moreTabs')}
              onClick={() => {
                if (!hasHorizontalOverflow) {
                  setOverflowMenuOpen(false);
                  setOverflowMenuTabIds([]);
                  return;
                }
                const nextOpen = !overflowMenuOpen;
                if (nextOpen) {
                  refreshOverflowMenuTabIds();
                }
                setOverflowMenuOpen(nextOpen);
              }}
            >
              <MoreIcon />
            </OverflowTrigger>
            {overflowMenuOpen ? (
              <OverflowMenu ref={overflowMenuRef}>
                {overflowItems.map((item) => {
                  if (item.kind === 'extra') {
                    return (
                      <OverflowMenuItem
                        key={`overflow-${item.id}`}
                        type="button"
                        $active={item.tab.active}
                        onClick={() => {
                          item.tab.onActivate();
                          setOverflowMenuOpen(false);
                        }}
                      >
                        <ExtraTabIcon tab={item.tab} />
                        <Name title={item.tab.title}>{item.tab.title}</Name>
                      </OverflowMenuItem>
                    );
                  }
                  return (
                    <OverflowMenuItem
                      key={`overflow-${item.id}`}
                      type="button"
                      $active={item.tab.id === activeTabId}
                      onClick={() => {
                        onActivate(item.tab.id);
                        setOverflowMenuOpen(false);
                      }}
                    >
                      <FileTabIcon tab={item.tab} />
                      <Name title={getDisplayName(item.tab)}>{getDisplayName(item.tab)}</Name>
                    </OverflowMenuItem>
                  );
                })}
              </OverflowMenu>
            ) : null}
          </OverflowSlot>
        ) : null}
      </TabsContainer>
      {draggingItem && dragPreview ? (
        <DragGhost
          ref={liftRef}
          data-file-tab-lift={draggingItem.id}
          aria-hidden="true"
          {...{ inert: '' }}
          $active={draggingItem.kind === 'file' ? draggingItem.id === activeTabId : draggingItem.tab.active}
          $external={draggingItem.kind === 'file' && draggingItem.tab.fileUrl.startsWith(LOCAL_PREVIEW_PREFIX)}
          $suspendHover
          style={{ width: dragPreview.width }}
        >
          {draggingItem.kind === 'extra' && draggingItem.tab.splitMembers
            ? <SplitTabContents members={draggingItem.tab.splitMembers} title={draggingItem.tab.title} disabled />
            : <>
              {draggingItem.kind === 'file' ? <FileTabIcon tab={draggingItem.tab} showTooltip={false} /> : <ExtraTabIcon tab={draggingItem.tab} showTooltip={false} />}
              <Name>{draggingItem.kind === 'file' ? getDisplayName(draggingItem.tab) : draggingItem.tab.title}</Name>
              <CloseButton as="span"><OutlineIcon name="close" variant="rounded" inheritColor /></CloseButton>
            </>}
        </DragGhost>
      ) : null}
      </TabsFrame>
    </>
  );
};

export default FileTabsBar;
