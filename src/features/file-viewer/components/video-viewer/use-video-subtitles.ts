import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { fetchNodeDetailById } from '@/features/file-explorer/services/file.api';
import { readLibrarySubtitle } from '@/features/file-viewer/timed-text/library-subtitle';
import { findActiveTimedTextCue } from '@/features/file-viewer/timed-text/subtitle';
import { buildVideoSubtitleSources } from '@/features/file-viewer/utils/video-subtitle-sources';
import {
  DEFAULT_SUBTITLE_BOTTOM_OFFSET, DEFAULT_SUBTITLE_FONT_SIZE, MAX_SUBTITLE_BOTTOM_OFFSET, MAX_SUBTITLE_FONT_SIZE,
  MIN_SUBTITLE_BOTTOM_OFFSET, MIN_SUBTITLE_FONT_SIZE, useTimedText,
} from '@/features/file-viewer/timed-text/useTimedText';
import { useI18n } from '@/shared/i18n/react';
import { preferredSubtitleTrack, subtitleTrackLabel, type EmbeddedSubtitleTrack } from '@/shared/video-tracks';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  changeVideoNode, readSubtitlePreferences, readVideoNode, type VideoNodeOwner, type VideoSubtitlePreferencePatch,
} from './video-node-preferences';
import type { VideoViewerSessionSnapshot } from './video-viewer-session';
import { useSubtitleWindows } from './use-subtitle-windows';

type AppearanceKey = 'fontSize' | 'bottomOffset';
const noTracks: EmbeddedSubtitleTrack[] = [];
const trackId = (index: number) => `embedded:${index}`;

function inRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function save(owner: VideoNodeOwner | null, patch: VideoSubtitlePreferencePatch, removeSourceIf?: number) {
  if (owner) void changeVideoNode(owner, { subtitles: patch, removeSourceIf })
    .catch(error => runtimeLogger.warn('保存视频字幕偏好失败', error));
}

export function useVideoSubtitles({
  owner, url, currentTime, subtitleSources, embeddedTracks = noTracks, embeddedLoading = false, embeddedError = false,
}: {
  owner: VideoNodeOwner | null;
  url: string;
  currentTime: number;
  subtitleSources?: FileViewerSubtitleSource[];
  embeddedTracks?: readonly EmbeddedSubtitleTrack[];
  embeddedLoading?: boolean;
  embeddedError?: boolean;
}) {
  const { locale, t } = useI18n();
  const text = useTimedText({ url, currentTime, subtitleSources, autoLoadFirst: false });
  const { readTrack, cues, error } = useSubtitleWindows({
    url, libraryId: owner?.libraryId ?? null, currentTime, enabled: text.subtitleEnabled,
    sourceId: text.loadedSubtitleSourceId, pending: text.pendingSourceId,
  });
  const { setSubtitleFontSize, setSubtitleBottomOffset, setSubtitleEnabled, loadLibrarySubtitle, librarySubtitleSources, loadTrack } = text;
  const session = useMemo(() => ({
    owner, url, visibilityTouched: false, warm: null as VideoViewerSessionSnapshot | null,
    selection: 'auto' as 'auto' | 'manual' | 'temporary-library',
    touched: new Set<AppearanceKey>(), pending: {} as VideoSubtitlePreferencePatch,
    autoId: '', lastEmbedded: '', lastLibrary: '',
  }), [owner, url]);
  const [restored, setRestored] = useState<{
    session: typeof session; source?: FileViewerSubtitleSource; missing?: number; preferredId?: string;
  }>();
  const commitSubtitleAppearance = useCallback(() => {
    if (!Object.keys(session.pending).length) return;
    save(session.owner, session.pending);
    session.pending = {};
  }, [session]);
  useEffect(() => commitSubtitleAppearance, [commitSubtitleAppearance]);

  useEffect(() => {
    setSubtitleFontSize(DEFAULT_SUBTITLE_FONT_SIZE);
    setSubtitleBottomOffset(DEFAULT_SUBTITLE_BOTTOM_OFFSET);
  }, [session, setSubtitleFontSize, setSubtitleBottomOffset]);

  useEffect(() => {
    let current = true;
    const restore = async () => {
      let source: FileViewerSubtitleSource | undefined;
      let missing: number | undefined;
      let preferredId: string | undefined;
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
          if (session.selection !== 'auto') return;
          if (!session.warm && !session.visibilityTouched && typeof pref.enabled === 'boolean') setSubtitleEnabled(pref.enabled);
          const id = pref.sourceNodeId;
          const index = pref.embeddedTrackIndex;
          if (typeof index === 'number' && Number.isSafeInteger(index) && index >= 0) {
            preferredId = trackId(index);
          } else if (typeof id === 'number' && Number.isSafeInteger(id) && id > 0) {
            // A retained tab may have an outdated list. Revalidate the remembered sibling.
            try {
              const node = await fetchNodeDetailById(id);
              if (!current || session.selection !== 'auto') return;
              source = node.id === id && node.libraryId === owner.libraryId && node.parentId === media.parentId
                ? buildVideoSubtitleSources([node], owner.libraryId)[0] : undefined;
              if (!source) missing = id;
            } catch (error) {
              if (error instanceof IpcRequestError && [404, 410].includes(error.status)) {
                missing = id;
                source = undefined;
              } else runtimeLogger.warn('读取已选字幕节点失败', error);
            }
            preferredId = source?.id ?? (missing === undefined ? `library:${owner.libraryId}:${id}` : undefined);
          }
        } catch (error) {
          runtimeLogger.warn('读取视频字幕偏好失败', error);
        }
      }
      if (!current || session.selection !== 'auto') return;
      if (missing !== undefined) save(owner, { sourceNodeId: null }, missing);
      setRestored({ session, source, missing, preferredId: preferredId ?? session.warm?.subtitleSourceId ?? undefined });
    };
    void restore();
    return () => { current = false; };
  }, [session, owner, setSubtitleBottomOffset, setSubtitleFontSize, setSubtitleEnabled]);

  const external = useMemo(() => {
    if (!restored || restored.session !== session) return librarySubtitleSources;
    const visible = librarySubtitleSources.filter(item => item.nodeId !== restored.missing);
    const { source } = restored;
    if (!source) return visible;
    if (visible.some(item => item.id === source.id)) return visible.map(item => item.id === source.id ? source : item);
    return [...visible, source];
  }, [librarySubtitleSources, restored, session]);

  const loadEmbedded = useCallback((track: EmbeddedSubtitleTrack, preserveEnabled: boolean) =>
    loadTrack(trackId(track.index), subtitleTrackLabel(track, locale), signal => readTrack(track.index, signal),
      'viewer.video.embeddedSubtitleFailed', { preserveEnabled, allowEmpty: true }), [loadTrack, locale, readTrack]);

  // Probe and node settings may arrive in either order. A saved internal track
  // waits for the probe. Other videos keep the existing external-file priority.
  useEffect(() => {
    if (!restored || restored.session !== session || session.selection !== 'auto') return;
    const { preferredId, source } = restored;
    const embedded = preferredId?.startsWith('embedded:');
    if (embedded && embeddedLoading) return;
    const chosen = embedded && embeddedTracks.find(track => track.supported && trackId(track.index) === preferredId);
    const fallback = external.find(item => item.id === preferredId) ?? external[0];
    const track = chosen || (!fallback && !embeddedLoading && preferredSubtitleTrack(embeddedTracks, locale));
    if (track) {
      const id = trackId(track.index);
      if (session.autoId === id) return;
      session.autoId = session.lastEmbedded = id;
      void loadEmbedded(track, true);
    } else if (fallback && session.autoId !== fallback.id) {
      session.autoId = session.lastLibrary = fallback.id;
      void loadLibrarySubtitle(fallback, { preserveEnabled: true }).then(result => {
        if (result !== 'missing' || session.selection !== 'auto' || source?.id !== fallback.id) return;
        save(owner, { sourceNodeId: null }, fallback.nodeId);
        setRestored(current => current === restored ? { session, missing: fallback.nodeId } : current);
      });
    }
  }, [restored, session, embeddedLoading, embeddedTracks, external, locale, loadEmbedded, loadLibrarySubtitle, owner]);

  const restoreWarmSubtitles = useCallback((snapshot: VideoViewerSessionSnapshot) => {
    session.warm = snapshot;
    if (session.selection === 'auto') {
      if (!session.visibilityTouched) setSubtitleEnabled(snapshot.subtitleEnabled);
      const preferredId = snapshot.subtitleSourceId;
      if (preferredId) setRestored(current => current?.session === session && !current.preferredId
        ? { ...current, preferredId } : current);
    }
    if (!session.touched.has('fontSize')) setSubtitleFontSize(snapshot.subtitleFontSize);
    if (!session.touched.has('bottomOffset')) setSubtitleBottomOffset(snapshot.subtitleBottomOffset);
  }, [session, setSubtitleEnabled, setSubtitleBottomOffset, setSubtitleFontSize]);

  const setAppearance = (key: AppearanceKey, value: number) => {
    session.touched.add(key);
    session.pending[key] = value;
    if (key === 'fontSize') setSubtitleFontSize(value);
    else setSubtitleBottomOffset(value);
  };
  const setVisible = (enabled: boolean) => {
    session.visibilityTouched = true;
    setSubtitleEnabled(enabled);
    if (session.selection !== 'temporary-library') save(owner, { enabled });
  };
  const loadTemporarySubtitle = (source: FileViewerSubtitleSource) => {
    session.selection = 'temporary-library';
    // A manual pick can come from any folder. Treat it like a local import so
    // neither the node preferences nor the warm snapshot retain a sibling ID.
    return loadTrack(null, source.fileName, () => readLibrarySubtitle(source), 'viewer.video.librarySubtitleFailed');
  };
  const selectSubtitle = async (source: FileViewerSubtitleSource) => {
    session.selection = 'manual';
    session.lastLibrary = source.id;
    const result = await loadLibrarySubtitle(source);
    if (result === 'loaded') save(owner, { sourceNodeId: source.nodeId, embeddedTrackIndex: null, ...(!text.subtitleEnabled && { enabled: true }) });
  };
  const selectEmbedded = async (id?: string) => {
    const track = embeddedTracks.find(item => item.supported && trackId(item.index) === (id ?? session.lastEmbedded))
      ?? (!id && preferredSubtitleTrack(embeddedTracks, locale));
    if (!track) return;
    session.selection = 'manual';
    session.lastEmbedded = trackId(track.index);
    const result = await loadEmbedded(track, false);
    if (result === 'loaded') save(owner, { sourceNodeId: null, embeddedTrackIndex: track.index, ...(!text.subtitleEnabled && { enabled: true }) });
  };
  const selectExternal = () => {
    const source = external.find(item => item.id === session.lastLibrary) ?? external[0];
    if (source) void selectSubtitle(source);
    else text.openSubtitlePicker();
  };
  const clearSubtitle = () => {
    text.clearSubtitle();
    if (session.selection !== 'temporary-library') save(owner, { sourceNodeId: null, embeddedTrackIndex: null });
    session.selection = 'manual';
  };
  const handleSubtitleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    if (!event.target.files?.length) return;
    session.selection = 'manual';
    await text.handleSubtitleFileChange(event);
  };
  const options = useMemo(() => embeddedTracks.map(track => ({
    value: trackId(track.index), label: subtitleTrackLabel(track, locale), disabled: !track.supported,
  })), [embeddedTracks, locale]);
  return {
    ...text, restoreWarmSubtitles, commitSubtitleAppearance, handleSubtitleFileChange, clearSubtitle,
    subtitleCues: cues ?? text.subtitleCues,
    activeSubtitleCue: cues ? (text.subtitleEnabled ? findActiveTimedTextCue(cues, currentTime) : null) : text.activeSubtitleCue,
    subtitleError: text.subtitleError ?? (error ? t('viewer.video.embeddedSubtitleFailed') : null),
    embeddedPanel: {
      options, loading: embeddedLoading, error: embeddedError, pending: text.pendingSourceId,
      selectEmbedded, selectExternal, setVisible,
    },
    // Temporary imports cannot be restored from a snapshot. Embedded tracks can be reopened by index.
    hasLocalSubtitle: text.pendingSourceId === 'local' || (text.subtitleCues.length > 0 && text.loadedSubtitleSourceId === null),
    loadTemporarySubtitle,
    librarySubtitleSources: external,
    loadLibrarySubtitle: selectSubtitle,
    setSubtitleFontSize: (value: number) => setAppearance('fontSize', value),
    setSubtitleBottomOffset: (value: number) => setAppearance('bottomOffset', value),
  };
}
