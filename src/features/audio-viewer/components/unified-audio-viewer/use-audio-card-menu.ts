import { useCallback, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import type { ContextMenuItem } from '@/components/ui/context-menu';
import { useNodePropertiesOverlay } from '@/features/file-explorer/hooks/useNodePropertiesOverlay';
import { downloadUrlToDesktopPath, pickDownloadDirectoryFromDesktop } from '@/features/file-explorer/services/desktop-download.api';
import { fetchNodeDetailById, getFileLink } from '@/features/file-explorer/services/file.api';
import { locateNodeInDirectoryTree } from '@/features/file-explorer/services/tree-locate';
import { openNativeMenu } from '@/service/overlay/native-menu.api';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { AudioArchiveCard } from './audio-viewer-content';

type AudioCardMenuItem =
  | { key: 'audio-divider'; type: 'divider' }
  | { key: 'play' | 'pause' | 'download' | 'locate' | 'properties'; label: string };

function getMenuItems(playing: boolean): AudioCardMenuItem[] {
  return [
    playing ? { key: 'pause', label: '暂停' } : { key: 'play', label: '播放' },
    { key: 'audio-divider', type: 'divider' },
    { key: 'download', label: '下载音频' },
    { key: 'locate', label: '在目录树中定位' },
    { key: 'properties', label: '属性' },
  ];
}

async function downloadAudio(card: AudioArchiveCard, libraryId: number, isCurrent: () => boolean) {
  const mediaId = card.mediaNodeId || card.id;
  const media = await fetchNodeDetailById(mediaId);
  if (!isCurrent()) return;
  if (media.id !== mediaId || media.libraryId !== libraryId || media.type !== 'file') {
    throw new Error('未找到这首歌对应的音频文件');
  }
  const directory = await pickDownloadDirectoryFromDesktop();
  if (directory.canceled || !directory.directoryPath || !isCurrent()) return;
  const fileName = buildFileFullName(media.name, media.ext || '');
  const url = await getFileLink(mediaId, libraryId);
  await downloadUrlToDesktopPath(url, directory.directoryPath, fileName);
  Toast.success(`下载完成：${fileName}`);
}

export function useAudioCardMenu({
  enabled,
  resourceScope,
  libraryId,
  isPlaying,
  onPlaybackChange,
}: {
  enabled: boolean;
  resourceScope: object;
  libraryId: number | null;
  isPlaying: (card: AudioArchiveCard) => boolean;
  onPlaybackChange: (card: AudioArchiveCard, playing: boolean) => void | Promise<void>;
}) {
  const { showNodeProperties } = useNodePropertiesOverlay({ libraryId });
  const scope = useRef(0);
  const native = useRef<ReturnType<typeof openNativeMenu>>(null);
  const [fallback, setFallback] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null);

  const closeNative = useCallback(() => {
    const session = native.current;
    native.current = null;
    if (session) void session.cancel().catch(error => runtimeLogger.warn('关闭歌曲菜单失败:', error));
  }, []);

  useLayoutEffect(() => {
    setFallback(null);
    return () => {
      scope.current += 1;
      closeNative();
    };
  }, [closeNative, enabled, resourceScope, libraryId]);

  const close = useCallback(() => setFallback(null), []);

  const open = useCallback((event: MouseEvent, card: AudioArchiveCard) => {
    event.preventDefault();
    event.stopPropagation();
    if (!enabled || !libraryId || !Number.isSafeInteger(card.id) || card.id <= 0) return;

    closeNative();
    setFallback(null);
    const openedScope = scope.current;
    const isCurrent = () => scope.current === openedScope;
    const anchor = event.type === 'click' ? event.currentTarget.getBoundingClientRect() : null;
    const x = anchor?.left ?? event.clientX;
    const y = anchor?.bottom ?? event.clientY;
    const items = getMenuItems(isPlaying(card));
    const select = async (key: string) => {
      if (!isCurrent() || !items.some(item => !('type' in item) && item.key === key)) return;
      try {
        if (key === 'play' || key === 'pause') {
          await onPlaybackChange(card, key === 'play');
        } else if (key === 'download') {
          await downloadAudio(card, libraryId, isCurrent);
        } else if (key === 'locate') {
          locateNodeInDirectoryTree({ libraryId, nodeId: card.id });
        } else if (key === 'properties') {
          await showNodeProperties({ id: card.id, label: card.title });
        }
      } catch (error) {
        runtimeLogger.error('歌曲菜单操作失败:', error);
        if (isCurrent()) Toast.error(error instanceof Error ? error.message : '歌曲操作失败');
      }
    };
    const showFallback = () => setFallback({
      x, y,
      items: items.map(item => 'type' in item ? item : {
        ...item, onClick: () => { close(); void select(item.key); },
      }),
    });
    const session = openNativeMenu({ x, y, items, iconTheme: 'material' });
    if (!session) {
      showFallback();
      return;
    }
    native.current = session;
    void session.result.then(result => {
      if (!isCurrent() || native.current !== session) return;
      native.current = null;
      if (result.type === 'action') void select(result.key);
    }, error => {
      if (!isCurrent() || native.current !== session) return;
      native.current = null;
      runtimeLogger.warn('打开歌曲系统菜单失败:', error);
      showFallback();
    });
  }, [close, closeNative, enabled, isPlaying, libraryId, onPlaybackChange, showNodeProperties]);

  return { open, close, fallback };
}
