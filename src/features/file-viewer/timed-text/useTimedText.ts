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
export const MIN_SUBTITLE_BOTTOM_OFFSET = 0;
export const MAX_SUBTITLE_BOTTOM_OFFSET = 160;

export function useTimedText({
  currentTime,
  autoLoadFirst = true,
  subtitleSources,
  url,
}: UseTimedTextOptions) {
  const { t } = useI18n();
  const subtitleInputRef = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [pendingSourceId, setPendingSourceId] = useState<string | null>(null);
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
    pending.current?.abort();
    pending.current = null;
    setPendingSourceId(null);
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
    allowEmpty = false,
  ): boolean => {
    const cues = parseTimedText(raw);
    if (!cues.length && !(allowEmpty && !raw.trim())) {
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

  // All three sources compete for one timeline. Abort extraction immediately,
  // and ignore late reads from providers that do not support cancellation.
  const loadTrack = useCallback(async (
    id: string | null, name: string, read: (signal: AbortSignal) => Promise<string>,
    failure: MessageKey, options?: { preserveEnabled?: boolean; allowEmpty?: boolean },
  ) => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    setPendingSourceId(id ?? 'local');
    setSubtitleError(null);
    try {
      const raw = await read(request.signal);
      if (request.signal.aborted) return;
      const loaded = applySubtitleText(raw, name, options?.preserveEnabled, options?.allowEmpty);
      setLoadedSubtitleSourceId(loaded ? id : null);
      return loaded ? 'loaded' as const : 'invalid' as const;
    } catch (error) {
      if (request.signal.aborted) return;
      runtimeLogger.error('Subtitle load failed', failure);
      setSubtitleFileName('');
      setLoadedSubtitleSourceId(null);
      setSubtitleCues([]);
      setSubtitleError(failure);
      if (error instanceof IpcRequestError && [404, 410].includes(error.status)) return 'missing' as const;
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setPendingSourceId(null);
      }
    }
  }, [applySubtitleText]);

  const loadLibrarySubtitle = useCallback((source: FileViewerSubtitleSource, options?: { preserveEnabled?: boolean }) =>
    loadTrack(source.id, source.fileName, () => readLibrarySubtitle(source), 'viewer.video.librarySubtitleFailed', options),
  [loadTrack]);

  const handleSubtitleFileChange = useCallback(async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      await loadTrack(null, file.name, () => file.text(), 'viewer.video.localSubtitleFailed');
    } finally {
      event.target.value = '';
    }
  }, [loadTrack]);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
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
    clearSubtitle: resetSubtitle,
    loadTrack,
    pendingSourceId,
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
