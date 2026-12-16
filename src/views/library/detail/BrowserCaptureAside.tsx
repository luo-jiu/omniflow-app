import { useRef, type ComponentProps } from 'react';
import type { BrowserWorkspaceHost } from '@/shared/browser-workspace-host';
import EmbeddedBrowserResourcePanel from '@/features/embedded-browser/resources/components/EmbeddedBrowserResourcePanel';
import { useHlsSaveMode } from '@/features/tab-memory-saver/preferences';
import { useBufferedLibraryImport } from '@/features/embedded-browser/resources/hooks/useBufferedLibraryImport';
import { MAX_BROWSER_RESOURCE_PANEL_WIDTH, MIN_BROWSER_RESOURCE_PANEL_WIDTH } from './layout-constants';
import { BrowserWorkspaceAside, BrowserWorkspaceAsideResizeHandle } from './layout-styles';

export default function BrowserCaptureAside({ width, onResize, libraryId, host, onRefreshDirectory, ...props }: ComponentProps<typeof EmbeddedBrowserResourcePanel> & {
  libraryId: number;
  host?: BrowserWorkspaceHost;
  onRefreshDirectory: (id: number) => Promise<void> | void;
  width: number; onResize: (width: number) => void;
}) {
  const { mode } = useHlsSaveMode();
  const save = useBufferedLibraryImport({ tabId: props.activeTabId, libraryId, host, onRefreshDirectory });
  const start = useRef<{ x: number; width: number } | null>(null);
  return <BrowserWorkspaceAside style={{ width, maxWidth: '76%' }}>
    <BrowserWorkspaceAsideResizeHandle onPointerDown={event => {
      if (event.button !== 0) return;
      event.preventDefault();
      start.current = { x: event.clientX, width: event.currentTarget.parentElement!.offsetWidth };
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      if (!start.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const next = Math.round(start.current.width - event.clientX + start.current.x);
      event.currentTarget.parentElement!.style.width = Math.min(MAX_BROWSER_RESOURCE_PANEL_WIDTH, Math.max(MIN_BROWSER_RESOURCE_PANEL_WIDTH, next)) + 'px';
    }} onLostPointerCapture={event => {
      if (!start.current) return;
      start.current = null;
      onResize(event.currentTarget.parentElement!.offsetWidth);
    }}/>
    <EmbeddedBrowserResourcePanel key={props.activeTabId} {...props} hlsMode={mode} host={host} libraryId={libraryId} onSaveToLibrary={save.open} librarySaveBusy={save.busy} librarySaveNotice={save.notice} />
    {save.picker}
  </BrowserWorkspaceAside>;
}
