import { useCallback, useEffect, useRef, useState } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { API_CONFIG } from '@/config/api';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import OutlineIcon from '@/components/ui/outline-icon';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { subscribeLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { recordLibraryVideoDuration } from '@/features/file-viewer/services/video-duration-observations';
import { useLiveI18n } from '@/shared/i18n/react';

interface VideoArchiveInlinePreviewProps {
  accountScope: string | null;
  libraryId: number;
  cardId: number;
  mediaNodeId: number;
  title: string;
  active: boolean;
  seekEnabled: boolean;
  onChange: (cardId: number, active: boolean) => void;
}

export function VideoArchiveInlinePreview({
  accountScope, libraryId, cardId, mediaNodeId, title, active, seekEnabled, onChange,
}: VideoArchiveInlinePreviewProps) {
  const { t, translate } = useLiveI18n();
  const layoutWindow = useViewerLayoutWindow();
  const controls = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [position, setPosition] = useState(0);

  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    const previous = video.current;
    video.current = element;
    if (previous && previous !== element) {
      previous.pause();
      previous.removeAttribute('src');
      previous.load();
    }
  }, []);

  const close = useCallback(() => {
    video.current?.pause();
    onChange(cardId, false);
  }, [cardId, onChange]);

  const fail = useCallback(() => {
    close();
    Toast.error(translate('archive.video.previewFailed'));
  }, [close, translate]);

  useEffect(() => {
    if (!active) {
      setUrl(null);
      setHasFrame(false);
      setPlaying(false);
      setDuration(0);
      setPosition(0);
      return;
    }
    let current = true;
    const backendScope = API_CONFIG.BASE_URL;
    const doc = layoutWindow.document;
    const owner = doc.defaultView ?? window;
    if (doc.hidden) {
      close();
      return;
    }
    const stop = () => {
      current = false;
      close();
    };
    const onVisibilityChange = () => { if (doc.hidden) stop(); };
    owner.addEventListener('blur', stop);
    doc.addEventListener('visibilitychange', onVisibilityChange);
    const cover = controls.current?.parentElement;
    const observer = cover && typeof layoutWindow.IntersectionObserver !== 'undefined'
      ? new layoutWindow.IntersectionObserver(entries => {
        if (current && entries.some(entry => !entry.isIntersecting)) stop();
      })
      : null;
    if (cover) observer?.observe(cover);
    const unsubscribe = subscribeLibraryFileContentChanged(change => {
      if (change.accountScope === accountScope && change.backendScope === backendScope
        && change.libraryId === libraryId && change.nodeId === mediaNodeId) stop();
    });
    void getFileLink(mediaNodeId, libraryId).then(link => {
      if (!current || API_CONFIG.BASE_URL !== backendScope) return;
      if (typeof link === 'string' && link) setUrl(link);
      else fail();
    }, () => { if (current && API_CONFIG.BASE_URL === backendScope) fail(); });
    return () => {
      current = false;
      observer?.disconnect();
      unsubscribe();
      owner.removeEventListener('blur', stop);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [accountScope, active, close, fail, layoutWindow, libraryId, mediaNodeId]);

  const playLabel = active && playing ? 'archive.video.pausePreview'
    : active && !url ? 'archive.video.cancelPreview' : 'archive.video.playPreview';

  return (
    <>
      {active && url && (
        <video
          ref={attachVideo}
          src={url}
          className="card-inline-video"
          data-has-frame={hasFrame}
          autoPlay
          muted
          playsInline
          disablePictureInPicture
          disableRemotePlayback
          aria-hidden="true"
          onLoadedMetadata={({ currentTarget }) => {
            if (currentTarget !== video.current || !Number.isFinite(currentTarget.duration) || currentTarget.duration <= 0) return;
            recordLibraryVideoDuration({ accountScope, libraryId, nodeId: mediaNodeId, durationSeconds: currentTarget.duration });
            setDuration(currentTarget.duration);
          }}
          onLoadedData={({ currentTarget }) => { if (currentTarget === video.current) setHasFrame(true); }}
          onPlaying={({ currentTarget }) => {
            if (currentTarget !== video.current) return;
            setHasFrame(true);
            setPlaying(true);
          }}
          onPause={({ currentTarget }) => { if (currentTarget === video.current) setPlaying(false); }}
          onEnded={({ currentTarget }) => { if (currentTarget === video.current) setPlaying(false); }}
          onTimeUpdate={seekEnabled ? ({ currentTarget }) => {
            if (currentTarget === video.current) setPosition(currentTarget.currentTime);
          } : undefined}
          onError={({ currentTarget }) => { if (currentTarget === video.current) fail(); }}
        />
      )}
      <div
        ref={controls}
        className="card-inline-controls"
        data-preview-active={active}
        onBlur={event => { if (active && !event.currentTarget.contains(event.relatedTarget)) close(); }}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === 'Escape' && active) close();
          if (event.repeat && event.target instanceof HTMLButtonElement) event.preventDefault();
        }}
      >
        <button
          type="button"
          className="card-play"
          aria-label={t(playLabel, { name: title })}
          aria-busy={active && !url}
          onClick={event => {
            if (event.detail > 1) return;
            event.currentTarget.focus({ preventScroll: true });
            if (!active) {
              onChange(cardId, true);
              return;
            }
            const element = video.current;
            if (!element) close();
            else if (element.paused) {
              void element.play().catch(error => {
                if (video.current === element && error?.name !== 'AbortError') fail();
              });
            } else element.pause();
          }}
        >
          {active && !url
            ? <OutlineIcon name="loading" inheritColor />
            : <OutlineIcon name={active && playing ? 'pause' : 'play'} variant="rounded" inheritColor />}
        </button>
        {active && hasFrame && seekEnabled && duration > 0 && (
          <AdjustmentSlider
            className="card-inline-seek"
            aria-label={t('archive.video.previewProgress')}
            aria-valuetext={t('archive.video.previewPosition', { seconds: Math.floor(position) })}
            min={0}
            max={duration}
            step={0.1}
            value={Math.min(position, duration)}
            onChange={({ currentTarget }) => {
              const time = currentTarget.valueAsNumber;
              const element = video.current;
              if (!element || !Number.isFinite(time)) return;
              element.currentTime = time;
              setPosition(time);
            }}
          />
        )}
      </div>
    </>
  );
}
