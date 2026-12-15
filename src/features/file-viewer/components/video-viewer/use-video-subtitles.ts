import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { fetchNodeDetailById } from '@/features/file-explorer/services/file.api';
import { buildVideoSubtitleSources } from '@/features/file-viewer/utils/video-subtitle-sources';
import {
  DEFAULT_SUBTITLE_BOTTOM_OFFSET, DEFAULT_SUBTITLE_FONT_SIZE, MAX_SUBTITLE_BOTTOM_OFFSET, MAX_SUBTITLE_FONT_SIZE,
  MIN_SUBTITLE_BOTTOM_OFFSET, MIN_SUBTITLE_FONT_SIZE, useTimedText,
} from '@/features/file-viewer/timed-text/useTimedText';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  changeVideoNode, readSubtitlePreferences, readVideoNode, type VideoNodeOwner, type VideoSubtitlePreferencePatch,
} from './video-node-preferences';
import type { VideoViewerSessionSnapshot } from './video-viewer-session';

type AppearanceKey = 'fontSize' | 'bottomOffset';

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function save(owner: VideoNodeOwner | null, patch: VideoSubtitlePreferencePatch, removeSourceIf?: number) {
  if (owner) void changeVideoNode(owner, { subtitles: patch, removeSourceIf })
    .catch(error => runtimeLogger.warn('保存视频字幕偏好失败', error));
}

export function useVideoSubtitles({ owner, url, currentTime, subtitleSources }: {
  owner: VideoNodeOwner | null;
  url: string;
  currentTime: number;
  subtitleSources?: FileViewerSubtitleSource[];
}) {
  const text = useTimedText({ url, currentTime, subtitleSources, autoLoadFirst: false });
  const { setSubtitleFontSize, setSubtitleBottomOffset, loadLibrarySubtitle, librarySubtitleSources } = text;
  const [restoredSource, setRestoredSource] = useState<FileViewerSubtitleSource | null>(null);
  const [missingSourceId, setMissingSourceId] = useState<number | null>(null);
  const [pendingLocalRead, setPendingLocalRead] = useState<symbol | null>(null);
  const session = useMemo(() => ({
    owner, url, sourceTouched: false, initialSourceLoaded: false, storedSource: false, warm: null as VideoViewerSessionSnapshot | null,
    touched: new Set<AppearanceKey>(), pending: {} as VideoSubtitlePreferencePatch,
  }), [owner, url]);
  const commitSubtitleAppearance = useCallback(() => {
    if (!Object.keys(session.pending).length) return;
    save(session.owner, session.pending);
    session.pending = {};
  }, [session]);
  useEffect(() => commitSubtitleAppearance, [commitSubtitleAppearance]);

  useEffect(() => {
    setRestoredSource(null);
    setMissingSourceId(null);
    setPendingLocalRead(null);
    setSubtitleFontSize(DEFAULT_SUBTITLE_FONT_SIZE);
    setSubtitleBottomOffset(DEFAULT_SUBTITLE_BOTTOM_OFFSET);
  }, [session, setSubtitleFontSize, setSubtitleBottomOffset]);

  useEffect(() => {
    let current = true;
    const restore = async () => {
      let source: FileViewerSubtitleSource | undefined;
      let unavailableId: number | undefined;
      if (owner) {
        try {
          const media = await readVideoNode(owner);
          if (!current) return;
          const pref = media.type === 'file' ? readSubtitlePreferences(media.viewMeta) : {};
          if (!session.touched.has('fontSize') && inRange(pref.fontSize, MIN_SUBTITLE_FONT_SIZE, MAX_SUBTITLE_FONT_SIZE)) {
            session.touched.add('fontSize');
            setSubtitleFontSize(pref.fontSize);
          }
          if (!session.touched.has('bottomOffset') && inRange(pref.bottomOffset, MIN_SUBTITLE_BOTTOM_OFFSET, MAX_SUBTITLE_BOTTOM_OFFSET)) {
            session.touched.add('bottomOffset');
            setSubtitleBottomOffset(pref.bottomOffset);
          }
          const id = pref.sourceNodeId;
          if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0 && !session.sourceTouched) {
            session.storedSource = true;
            source = librarySubtitleSources.find(item => item.nodeId === id && item.libraryId === owner.libraryId);
            // A retained tab may have an outdated list. Check the remembered node, even if its object URL still works.
            try {
              const node = await fetchNodeDetailById(id);
              if (!current || session.sourceTouched) return;
              source = node.id === id && node.libraryId === owner.libraryId && node.parentId === media.parentId
                ? buildVideoSubtitleSources([node], owner.libraryId)[0] : undefined;
              if (!source) unavailableId = id;
              else setRestoredSource(source);
            } catch (error) {
              if (error instanceof IpcRequestError && [404, 410].includes(error.status)) {
                unavailableId = id;
                source = undefined;
              } else runtimeLogger.warn('读取已选字幕节点失败', error);
            }
          }
        } catch (error) {
          runtimeLogger.warn('读取视频字幕偏好失败', error);
        }
      }
      if (!current || session.sourceTouched) return;
      session.initialSourceLoaded = true;
      const clearMissing = (id: number) => {
        setMissingSourceId(id);
        setRestoredSource(null);
        save(owner, { sourceNodeId: null }, id);
      };
      if (unavailableId !== undefined) clearMissing(unavailableId);
      if (source) {
        const result = await loadLibrarySubtitle(source, { preserveEnabled: true });
        if (!current || session.sourceTouched || result !== 'missing') return;
        unavailableId = source.nodeId;
        clearMissing(unavailableId);
      }
      const candidates = librarySubtitleSources.filter(item => item.nodeId !== unavailableId);
      const fallback = candidates.find(item => item.id === session.warm?.subtitleSourceId) ?? candidates[0];
      if (fallback) await loadLibrarySubtitle(fallback, { preserveEnabled: true });
    };
    void restore();
    return () => { current = false; };
  }, [session, owner, librarySubtitleSources, loadLibrarySubtitle, setSubtitleBottomOffset, setSubtitleFontSize]);

  const restoreWarmSubtitles = useCallback((snapshot: VideoViewerSessionSnapshot) => {
    session.warm = snapshot;
    if (session.initialSourceLoaded && !session.sourceTouched && !session.storedSource && snapshot.subtitleSourceId) {
      const warmSource = librarySubtitleSources.find(item => item.id === snapshot.subtitleSourceId);
      if (warmSource) void loadLibrarySubtitle(warmSource, { preserveEnabled: true });
    }
    if (!session.touched.has('fontSize')) setSubtitleFontSize(snapshot.subtitleFontSize);
    if (!session.touched.has('bottomOffset')) setSubtitleBottomOffset(snapshot.subtitleBottomOffset);
  }, [session, librarySubtitleSources, loadLibrarySubtitle, setSubtitleBottomOffset, setSubtitleFontSize]);

  const setAppearance = (key: AppearanceKey, value: number) => {
    session.touched.add(key);
    session.pending[key] = value;
    if (key === 'fontSize') setSubtitleFontSize(value);
    else setSubtitleBottomOffset(value);
  };
  const selectSubtitle = async (source: FileViewerSubtitleSource) => {
    session.sourceTouched = true;
    setPendingLocalRead(null);
    const result = await loadLibrarySubtitle(source);
    if (result === 'loaded') save(owner, { sourceNodeId: source.nodeId });
  };
  const clearSubtitle = () => {
    session.sourceTouched = true;
    setPendingLocalRead(null);
    text.clearSubtitle();
    save(owner, { sourceNodeId: null });
  };
  const handleSubtitleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!event.target.files?.length) return;
    session.sourceTouched = true;
    const request = Symbol();
    setPendingLocalRead(request);
    try {
      await text.handleSubtitleFileChange(event);
    } finally {
      setPendingLocalRead(current => current === request ? null : current);
    }
  };

  return {
    ...text, restoreWarmSubtitles, commitSubtitleAppearance, handleSubtitleFileChange, clearSubtitle,
    // A local selection cannot be restored from the library source ID in a snapshot.
    hasLocalSubtitle: pendingLocalRead !== null || (text.subtitleCues.length > 0 && text.loadedSubtitleSourceId === null),
    librarySubtitleSources: useMemo(() => {
      const visible = librarySubtitleSources.filter(item => item.nodeId !== missingSourceId);
      if (!restoredSource) return visible;
      if (visible.some(item => item.id === restoredSource.id)) {
        return visible.map(item => item.id === restoredSource.id ? restoredSource : item);
      }
      return [...visible, restoredSource];
    }, [librarySubtitleSources, missingSourceId, restoredSource]),
    loadLibrarySubtitle: selectSubtitle,
    setSubtitleFontSize: (value: number) => setAppearance('fontSize', value),
    setSubtitleBottomOffset: (value: number) => setAppearance('bottomOffset', value),
  };
}
