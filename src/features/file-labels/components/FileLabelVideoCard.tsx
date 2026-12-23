import { useCallback, useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';
import { videoFrameSampleTimes } from '@/utils/video-frame';
import type { VideoSourceUpdate, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { useFileListBlur } from '../hooks/useFileListBlur';
import { PreviewSlot, ResultCard } from './file-label-results.styles';

// The largest grid preview is 192 CSS pixels wide. Allow a 2× still.
const MAX_POSTER_EDGE = 384;

function posterEdge(element: HTMLElement) {
  const displayEdge = Math.max(element.clientWidth, element.clientHeight);
  return Math.min(MAX_POSTER_EDGE, Math.round((displayEdge || MAX_POSTER_EDGE) * (window.devicePixelRatio || 1)));
}

function seekPreview(element: HTMLVideoElement | null, time: number) {
  if (!element || element.currentTime === time) return;
  try { element.currentTime = time; } catch { /* Keep the available frame for non-seekable media. */ }
}

const VideoFrame = styled.span`
  position: relative;
  display: grid;
  place-items: center;
  &:not(.file-label-thumbnail) {
    position: absolute;
    inset: 0;
  }
  video, canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: inherit;
  }
  .inline-video-control {
    ${focusVisibleStyles}
    position: absolute;
    inset: auto 0 0 auto;
    display: grid;
    place-items: center;
    width: 24px;
    aspect-ratio: 1;
    box-sizing: border-box;
    border: 0;
    border-radius: 50%;
    padding: 3px;
    background: transparent;
    color: var(--semi-color-warning);
    cursor: pointer;
    opacity: 0;
    pointer-events: none;
  }
  &[data-has-frame='true'] .inline-video-control {
    inset: 50% auto auto 50%;
    translate: -50% -50%;
    width: clamp(24px, 32%, 28px);
    padding: 2px;
    border-radius: 50%;
    color: #fff;
    background: rgb(0 0 0 / 60%);
    box-shadow: inset 0 0 0 1px rgb(255 255 255 / 35%);
  }
  [data-file-label-node-id]:hover & .inline-video-control,
  .inline-video-control:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
  .inline-video-control .app-outline-icon {
    max-width: 18px;
    max-height: 18px;
  }
  &[data-has-frame='true'] .inline-video-control:is(:hover, :focus-visible) {
    background: rgb(0 0 0 / 76%);
  }
`;

interface VideoPreviewProps {
  nodeId: number;
  name: string;
  fallback: ReactNode;
  sources: ReturnType<typeof useFileLabelVideoSources>;
  retainPreviews?: boolean;
  tabIndex?: number;
}

type CardProps = VideoPreviewProps & Omit<HTMLAttributes<HTMLDivElement>, 'onClick' | 'onDoubleClick' | 'onSelect'> & {
  selected: boolean;
  caption: ReactNode;
  onSelect: (event: MouseEvent<HTMLElement>) => void;
  onOpen?: () => void;
};

export function FileLabelVideoCard({
  nodeId, name, selected, sources, retainPreviews, fallback, caption, onSelect, onOpen, ...props
}: CardProps) {
  return <ResultCard as="div" {...props} role="group" data-selected={selected}
    onClick={event => {
      if (event.detail > 1) return;
      event.currentTarget.focus({ preventScroll: true });
      onSelect(event);
    }}
    onDoubleClick={onOpen}>
    <FileVideoPreview nodeId={nodeId} name={name} sources={sources} retainPreviews={retainPreviews}
      tabIndex={props.tabIndex} fallback={fallback} />
    {caption}
  </ResultCard>;
}

export function FileVideoPreview({
  nodeId, name, sources, retainPreviews = Boolean(sources), fallback, tabIndex,
}: VideoPreviewProps) {
  const { t } = useI18n();
  const card = useRef<HTMLSpanElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const poster = useRef<HTMLCanvasElement>(null);
  const posterTime = useRef(0);
  const capturedEdge = useRef(0);
  const [hasPoster, setHasPoster] = useState(false);
  const [source, setSource] = useState<VideoSourceUpdate>({ visible: false });
  const [hasFrame, setHasFrame] = useState(false);
  const [aspectRatio, setAspectRatio] = useState(16 / 9);
  const [mode, setMode] = useState<'cover' | 'playing' | 'paused'>('cover');
  const wantPlay = mode === 'playing';
  const url = sources && source.url;
  const resetPreview = useCallback(() => {
    video.current?.pause();
    seekPreview(video.current, 0);
    setMode('cover');
  }, []);
  useFileListBlur(card, { enabled: mode !== 'cover', onBlur: resetPreview });
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    const previous = video.current;
    video.current = element;
    if (previous && previous !== element) {
      previous.pause();
      previous.removeAttribute('src');
      previous.load();
    }
  }, []);
  useLayoutEffect(() => {
    setSource({ visible: false });
    setHasFrame(false);
    setMode('cover');
    if (!card.current || !sources) return;
    return sources.observe(card.current, nodeId, update => {
      if (!update.visible || update.failed) {
        setMode('cover');
        setHasFrame(false);
      }
      if (!update.visible) setHasPoster(!!update.poster);
      setSource(update);
    }, { gridPoster: retainPreviews ? poster : undefined });
  }, [sources, nodeId, retainPreviews]);
  useLayoutEffect(() => {
    if (!retainPreviews && !sources) setHasPoster(false);
  }, [retainPreviews, sources]);

  // Keep the sampled cover intact. A manual pause displays the video itself.
  const capturePoster = useCallback((element: HTMLVideoElement, resizing = false) => {
    const canvas = poster.current;
    if (mode !== 'cover' || element !== video.current || !canvas || element.seeking || !element.videoWidth || !element.videoHeight) return;
    const maxEdge = posterEdge(element);
    const scale = Math.min(1, maxEdge / Math.max(element.videoWidth, element.videoHeight));
    const width = Math.max(1, Math.round(element.videoWidth * scale));
    const height = Math.max(1, Math.round(element.videoHeight * scale));
    if (canvas.width >= width && canvas.height >= height) return;
    if (canvas.width && element.currentTime !== posterTime.current) {
      // After a rewind, enlarge from the same sampled frame on seeked.
      if (resizing) seekPreview(element, posterTime.current);
      return;
    }
    const context = canvas.getContext('2d');
    if (!context) return;
    canvas.width = width;
    canvas.height = height;
    try {
      context.imageSmoothingQuality = 'high';
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      posterTime.current = element.currentTime;
      capturedEdge.current = maxEdge;
      setHasPoster(true);
    } catch {
      canvas.width = canvas.height = 0;
      setHasPoster(false);
    }
  }, [mode]);

  function handleFrame(element: HTMLVideoElement) {
    if (element !== video.current || !card.current || element.seeking) return;
    if (!hasFrame) {
      if (element.videoWidth && element.videoHeight) setAspectRatio(element.videoWidth / element.videoHeight);
      sources?.frameSettled(card.current);
      setHasFrame(true);
    }
    capturePoster(element);
  }

  // A retained still may be all that remains after scrolling. Only decode again if it grew.
  useLayoutEffect(() => {
    const element = video.current ?? poster.current;
    if (!element || !sources || !source.visible || source.failed || !hasPoster || mode !== 'cover'
      || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (video.current) {
        if (hasFrame) capturePoster(video.current, true);
      } else if (card.current && posterEdge(element) > capturedEdge.current) {
        sources.requestFrame(card.current, 'resize');
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [url, hasFrame, hasPoster, mode, capturePoster, sources, source.visible, source.failed]);

  useLayoutEffect(() => {
    if (!wantPlay || !sources) return;
    let current = true;
    const element = video.current;
    if (element?.ownerDocument.hidden) resetPreview();
    else if (element && url) void element.play().catch(() => { if (current) resetPreview(); });
    return () => {
      current = false;
      element?.pause();
    };
  }, [wantPlay, sources, url, resetPreview]);
  // A signed URL can outlive its disk or network connection.
  useLayoutEffect(() => {
    if (!sources || !source.visible || !source.failed) return;
    const retry = () => {
      if (card.current) sources.requestFrame(card.current, 'retry');
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [sources, source.visible, source.failed]);
  const action = source.failed ? t('archive.video.retryPreview', { name })
    : t(wantPlay ? 'archive.video.pausePreview' : 'archive.video.playPreview', { name });
  const showPoster = hasPoster && (mode === 'cover' || !hasFrame);
  const framed = hasFrame || showPoster;
  return <PreviewSlot ref={card} data-video-preview={nodeId}>
    {!framed && fallback}
    <VideoFrame data-has-frame={framed} className={framed ? 'file-label-thumbnail' : undefined}
      style={framed ? { aspectRatio, width: `min(var(--file-media-width), var(--file-media-height) * ${aspectRatio})` } : undefined}>
      {(url || (retainPreviews && hasPoster)) && <canvas ref={poster} width={0} height={0} aria-hidden="true"
        style={{ visibility: showPoster ? 'visible' : 'hidden' }} />}
      {url && <video ref={attachVideo} src={url} muted playsInline preload="metadata" disablePictureInPicture
        aria-hidden="true" style={{ opacity: hasFrame && !showPoster ? 1 : 0 }} onLoadedMetadata={event => {
          const element = event.currentTarget;
          if (mode === 'cover' && Number.isFinite(element.duration) && element.duration > 0) {
            seekPreview(element, hasPoster ? posterTime.current : Math.min(videoFrameSampleTimes[0], element.duration / 2));
          }
        }}
        onLoadedData={event => handleFrame(event.currentTarget)}
        onSeeked={event => handleFrame(event.currentTarget)}
        onEnded={resetPreview} onPause={event => {
          const element = event.currentTarget;
          if (element !== video.current || !element.paused || element.ended) return;
          setMode(previous => previous === 'playing' ? 'paused' : previous);
        }}
        onError={event => {
          if (event.currentTarget !== video.current || !card.current) return;
          sources.frameSettled(card.current);
          setMode('cover');
          setHasFrame(false);
          setSource({ visible: true, failed: true });
        }} />}
      {sources && source.visible && (source.failed || framed) && <button
        type="button"
        className="inline-video-control"
        aria-label={action}
        title={action}
        aria-pressed={source.failed ? undefined : wantPlay}
        tabIndex={tabIndex}
        onClick={event => {
          event.stopPropagation();
          if (event.detail > 1 || !sources || !card.current) return;
          event.currentTarget.focus({ preventScroll: true });
          if (source.failed) { sources.requestFrame(card.current, 'retry'); return; }
          if (!url && !wantPlay) sources.requestFrame(card.current, 'play');
          if (mode === 'cover') seekPreview(video.current, 0);
          setMode(wantPlay ? 'paused' : 'playing');
        }}
        onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
        }}
      >
        {source.failed ? <OutlineIcon name="alert" inheritColor />
          : <OutlineIcon name={wantPlay ? 'pause' : 'play'} variant="rounded" inheritColor />}
      </button>}
    </VideoFrame>
  </PreviewSlot>;
}
