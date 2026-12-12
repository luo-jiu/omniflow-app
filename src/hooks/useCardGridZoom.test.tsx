import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { API_CONFIG } from '@/config/api';
import { useCardGridZoom, type CardGridZoomOptions } from './useCardGridZoom';

it('reads existing archive preferences and keeps an ordinary gallery grid independent from its archive and detail view', () => {
  const archivedKey = `omniflow:archive-card-zoom:v1:${JSON.stringify([API_CONFIG.BASE_URL, 'user:7', 42, 77, 'gallery_archive'])}:grid`;
  const stored = new Map([[archivedKey, '1.4']]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => { stored.set(key, value); },
  });
  type Shortcut = Parameters<Window['electronAPI']['onViewerZoomShortcut']>[0];
  let shortcut: Shortcut | undefined;
  vi.stubGlobal('window', { electronAPI: { onViewerZoomShortcut: (receive: Shortcut) => {
    shortcut = receive;
    return () => { shortcut = undefined; };
  } } });
  const capture = vi.fn();
  let scale: number;
  function Cards({ viewerKind, detail }: { viewerKind: CardGridZoomOptions['viewerKind']; detail?: boolean }) {
    scale = useCardGridZoom({ active: true, accountScope: 'user:7', libraryId: 42, folderNodeId: 77, viewerKind },
      detail ? null : 'grid', capture).scale;
    return null;
  }

  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => { renderer = create(<Cards viewerKind="gallery_archive" />); });
    expect(scale!).toBe(1.4);
    act(() => renderer!.update(<Cards viewerKind="gallery" />));
    expect(scale!).toBe(1);
    const fromGrid = shortcut!;
    act(() => fromGrid({ action: 'zoom-in' }));
    expect(scale!).toBe(1.18);
    expect(capture).toHaveBeenCalledOnce();
    act(() => renderer!.update(<Cards viewerKind="gallery" detail />));
    expect(shortcut).toBeUndefined();
    act(() => fromGrid({ action: 'reset' }));
    expect(capture).toHaveBeenCalledOnce();
    act(() => renderer!.update(<Cards viewerKind="gallery_archive" />));
    expect(scale!).toBe(1.4);
    act(() => renderer!.update(<Cards viewerKind="gallery" />));
    expect(scale!).toBe(1.18);
    expect(stored.get(archivedKey)).toBe('1.4');
  } finally {
    act(() => renderer?.unmount());
    vi.unstubAllGlobals();
  }
});
