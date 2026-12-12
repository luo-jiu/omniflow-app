import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { useI18n } from '@/shared/i18n/react';
import type { MessageKey } from '@/shared/i18n';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { findActiveTimedTextCue, parseTimedText, type TimedTextCue } from './subtitle';
import { orderedLibrarySubtitles, readLibrarySubtitle } from './library-subtitle';

interface UseTimedTextOptions {
  currentTime: number;
  autoLoadFirst?: boolean;
  subtitleSources?: FileViewerSubtitleSource[];
  url: string;
}

export const DEFAULT_SUBTITLE_FONT_SIZE = 44;
export const MIN_SUBTITLE_FONT_SIZE = 28;
export const MAX_SUBTITLE_FONT_SIZE = 72;
export const DEFAULT_SUBTITLE_BOTTOM_OFFSET = 72;
export const MIN_SUBTITLE_BOTTOM_OFFSET = 36;
export const MAX_SUBTITLE_BOTTOM_OFFSET = 160;

export function useTimedText({
  currentTime,
  autoLoadFirst = true,
  subtitleSources,
  url,
}: UseTimedTextOptions) {
  const { t } = useI18n();
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const subtitleLoadRequestIdRef = useRef(0);
  const isMountedRef = useRef(true);
  const subtitleEnabledPreferenceRef = useRef(true);

  const [subtitleEnabled, setSubtitleEnabledState] = useState(true);
  const [subtitleFileName, setSubtitleFileName] = useState('');
  const [loadedSubtitleSourceId, setLoadedSubtitleSourceId] = useState<string | null>(null);
  const [errorKey, setSubtitleError] = useState<MessageKey | null>(null);
  const [subtitleCues, setSubtitleCues] = useState<TimedTextCue[]>([]);
  const [subtitleFontSize, setSubtitleFontSize] = useState(DEFAULT_SUBTITLE_FONT_SIZE);
  const [subtitleBottomOffset, setSubtitleBottomOffset] = useState(DEFAULT_SUBTITLE_BOTTOM_OFFSET);

  const librarySubtitleSources = useMemo(() => orderedLibrarySubtitles(subtitleSources), [subtitleSources]);

  const activeSubtitleCue = useMemo(() => {
    if (!subtitleEnabled) return null;
    return findActiveTimedTextCue(subtitleCues, currentTime);
  }, [currentTime, subtitleCues, subtitleEnabled]);

  const setSubtitleEnabled = useCallback((enabled: boolean) => {
    subtitleEnabledPreferenceRef.current = enabled;
    setSubtitleEnabledState(enabled);
  }, []);

  const resetSubtitle = useCallback(() => {
    subtitleLoadRequestIdRef.current += 1;
    setSubtitleFileName('');
    setLoadedSubtitleSourceId(null);
    setSubtitleError(null);
    setSubtitleCues([]);
    setSubtitleEnabled(true);
  }, [setSubtitleEnabled]);

  const openSubtitlePicker = useCallback(() => {
    subtitleInputRef.current?.click();
  }, []);

  const applySubtitleText = useCallback((
    raw: string,
    displayName: string,
    preserveEnabled = false,
  ): boolean => {
    const cues = parseTimedText(raw);
    if (cues.length === 0) {
      setSubtitleFileName('');
      setSubtitleCues([]);
      setSubtitleError('viewer.video.invalidSubtitle');
      return false;
    }
    setSubtitleFileName(displayName);
    setSubtitleCues(cues);
    setSubtitleError(null);
    if (!preserveEnabled) {
      setSubtitleEnabled(true);
    } else {
      setSubtitleEnabledState(subtitleEnabledPreferenceRef.current);
    }
    return true;
  }, [setSubtitleEnabled]);

  const loadLibrarySubtitle = useCallback(async (
    source: FileViewerSubtitleSource,
    options?: { preserveEnabled?: boolean },
  ) => {
    const requestId = subtitleLoadRequestIdRef.current + 1;
    subtitleLoadRequestIdRef.current = requestId;

    try {
      const raw = await readLibrarySubtitle(source);
      if (!isMountedRef.current || requestId !== subtitleLoadRequestIdRef.current) {
        return;
      }
      const loaded = applySubtitleText(raw, source.fileName, options?.preserveEnabled);
      setLoadedSubtitleSourceId(loaded ? source.id : null);
      return loaded ? 'loaded' as const : 'invalid' as const;
    } catch (error) {
      if (!isMountedRef.current || requestId !== subtitleLoadRequestIdRef.current) {
        return;
      }
      runtimeLogger.error('加载库内字幕失败:', error);
      setSubtitleFileName('');
      setLoadedSubtitleSourceId(null);
      setSubtitleCues([]);
      setSubtitleError('viewer.video.librarySubtitleFailed');
      if (error instanceof IpcRequestError && [404, 410].includes(error.status)) return 'missing' as const;
    }
  }, [applySubtitleText]);

  const clearSubtitle = useCallback(() => {
    resetSubtitle();
  }, [resetSubtitle]);

  const handleSubtitleFileChange = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const requestId = subtitleLoadRequestIdRef.current + 1;
    subtitleLoadRequestIdRef.current = requestId;

    try {
      const raw = await file.text();
      if (!isMountedRef.current || requestId !== subtitleLoadRequestIdRef.current) {
        return;
      }
      applySubtitleText(raw, file.name);
      setLoadedSubtitleSourceId(null);
    } catch (error) {
      if (!isMountedRef.current || requestId !== subtitleLoadRequestIdRef.current) {
        return;
      }
      runtimeLogger.error('读取字幕文件失败:', error);
      setSubtitleFileName('');
      setLoadedSubtitleSourceId(null);
      setSubtitleCues([]);
      setSubtitleError('viewer.video.localSubtitleFailed');
    } finally {
      event.target.value = '';
    }
  }, [applySubtitleText]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      subtitleLoadRequestIdRef.current += 1;
    };
  }, []);

  useEffect(() => {
    resetSubtitle();
  }, [resetSubtitle, url]);

  useEffect(() => {
    const firstSource = librarySubtitleSources[0];
    if (!autoLoadFirst || !firstSource) return;
    void loadLibrarySubtitle(firstSource, { preserveEnabled: true });
  }, [autoLoadFirst, librarySubtitleSources, loadLibrarySubtitle, url]);

  return {
    activeSubtitleCue,
    clearSubtitle,
    handleSubtitleFileChange,
    librarySubtitleSources,
    loadLibrarySubtitle,
    loadedSubtitleSourceId,
    openSubtitlePicker,
    setSubtitleBottomOffset,
    setSubtitleEnabled,
    setSubtitleFontSize,
    subtitleBottomOffset,
    subtitleCues,
    subtitleEnabled,
    subtitleError: errorKey ? t(errorKey) : null,
    subtitleFileName,
    subtitleFontSize,
    subtitleInputRef,
  };
}
