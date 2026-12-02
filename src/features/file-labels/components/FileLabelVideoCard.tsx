import { useCallback, useLayoutEffect, useRef, useState, type HTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import type { VideoSourceUpdate, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { PreviewSlot, ResultCard } from './file-label-results.styles';

const VideoFrame = styled.span`
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  video, canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 3px;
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
  .inline-video-control .app-outline-icon {
    max-width: 18px;
    max-height: 18px;
  }
  &[data-has-frame='true'] .inline-video-control:is(:hover, :focus-visible) {
    background: rgb(0 0 0 / 76%);
  }
`;

type CardProps = Omit<HTMLAttributes<HTMLDivElement>, 'onClick' | 'onDoubleClick' | 'onBlur' | 'onSelect'> & {
  nodeId: number;
  name: string;
  selected: boolean;
  caption: ReactNode;
  fallback: ReactNode;
  sources: ReturnType<typeof useFileLabelVideoSources>;
  retainPreviews?: boolean;
  onSelect: (event: MouseEvent<HTMLElement>) => void;
  onOpen: () => void;
};

export function FileLabelVideoCard({
  nodeId, name, selected, sources, retainPreviews = Boolean(sources), fallback, caption, onSelect, onOpen, ...props
}: CardProps) {
  const card = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const position = useRef(0);
  const poster = useRef<HTMLCanvasElement>(null);
  const [hasPoster, setHasPoster] = useState(false);
  const [source, setSource] = useState<VideoSourceUpdate>({ visible: false });
  const [hasFrame, setHasFrame] = useState(false);
  const [wantPlay, setWantPlay] = useState(false);
  const url = sources && source.url;
  const pause = useCallback(() => { setWantPlay(false); video.current?.pause(); }, []);
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    const previous = video.current;
    video.current = element;
    if (previous && previous !== element) {
      if (Number.isFinite(previous.currentTime)) position.current = previous.ended ? 0 : previous.currentTime;
      previous.pause();
      previous.removeAttribute('src');
      previous.load();
    }
  }, []);
  useLayoutEffect(() => {
    setSource({ visible: false });
    setHasFrame(false);
    pause();
    if (!card.current || !sources) return;
    return sources.observe(card.current, nodeId, update => {
      if (!update.visible || update.failed) {
        pause();
        setHasFrame(false);
        setHasPoster(false);
      }
      setSource(update);
    });
  }, [sources, nodeId, pause]);
  useLayoutEffect(() => {
    if (!retainPreviews) setHasPoster(false);
  }, [retainPreviews]);

  function capturePoster(element: HTMLVideoElement) {
    const canvas = poster.current;
    if (element !== video.current || !canvas || canvas.width || element.seeking || !element.videoWidth || !element.videoHeight) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const maxEdge = Math.min(240, (element.clientWidth || 240) * (window.devicePixelRatio || 1));
    const scale = Math.min(1, maxEdge / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = Math.max(1, Math.round(element.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(element.videoHeight * scale));
    try {
      context.drawImage(element, 0, 0, canvas.width, canvas.height);
      setHasPoster(true);
    } catch {
      canvas.width = canvas.height = 0;
    }
  }

  useLayoutEffect(() => {
    if (!wantPlay || !sources) return;
    const visibilityChange = () => { if (document.hidden) pause(); };
    window.addEventListener('blur', pause);
    document.addEventListener('visibilitychange', visibilityChange);
    let current = true;
    const element = video.current;
    if (document.hidden) pause();
    else if (element && url) void element.play().catch(() => { if (current) pause(); });
    return () => {
      current = false;
      window.removeEventListener('blur', pause);
      document.removeEventListener('visibilitychange', visibilityChange);
      element?.pause();
    };
  }, [wantPlay, sources, url, pause]);
  // A signed URL can outlive its disk or network connection.
  useLayoutEffect(() => {
    if (!sources || !source.visible || !source.failed) return;
    const retry = () => {
      if (card.current) sources.requestPlay(card.current, true);
    };
    window.addEventListener('online', retry);
    window.addEventListener('focus', retry);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retry);
    };
  }, [sources, source.visible, source.failed]);
  const action = source.failed ? '视频预览暂不可用，点击重试' : wantPlay ? '暂停预览' : '播放预览';
  return <ResultCard as="div" {...props} ref={card} role="group" data-selected={selected}
    onClick={event => {
      if (event.detail > 1) return;
      event.currentTarget.focus({ preventScroll: true });
      onSelect(event);
    }}
    onDoubleClick={onOpen}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) pause(); }}>
    <PreviewSlot><VideoFrame data-has-frame={hasFrame}>
      {!hasFrame && !(retainPreviews && hasPoster) && <span className="file-label-preview-icon" aria-hidden="true">{fallback}</span>}
      {retainPreviews && (hasPoster || url) && <canvas ref={poster} width={0} height={0} aria-hidden="true"
        style={{ visibility: hasPoster && !hasFrame ? 'visible' : 'hidden' }} />}
      {url && <video ref={attachVideo} src={url} muted playsInline preload="metadata" disablePictureInPicture
        aria-hidden="true" style={{ opacity: hasFrame ? 1 : 0 }} onLoadedMetadata={event => {
          const element = event.currentTarget;
          if (Number.isFinite(element.duration) && element.duration > 0) {
            try {
              element.currentTime = position.current > 0 && position.current < element.duration
                ? position.current : Math.min(0.2, element.duration / 2);
            } catch { /* A non-seekable response can still display its first frame. */ }
          }
        }}
        onLoadedData={event => {
          if (event.currentTarget !== video.current || !card.current) return;
          sources.frameSettled(card.current);
          capturePoster(event.currentTarget);
          setHasFrame(true);
        }} onSeeked={event => capturePoster(event.currentTarget)} onEnded={pause} onPause={event => {
          if (event.currentTarget === video.current && event.currentTarget.paused) setWantPlay(false);
        }}
        onError={event => {
          if (event.currentTarget !== video.current || !card.current) return;
          sources.frameSettled(card.current);
          pause();
          setHasFrame(false);
          setHasPoster(false);
          setSource({ visible: true, failed: true });
        }} />}
      {(source.failed || hasFrame) && <button
        type="button"
        className="inline-video-control"
        aria-label={`${action} ${name}`}
        title={action}
        aria-pressed={source.failed ? undefined : wantPlay}
        tabIndex={props.tabIndex}
        onClick={event => {
          event.stopPropagation();
          if (event.detail > 1 || !sources || !card.current) return;
          event.currentTarget.focus({ preventScroll: true });
          if (wantPlay) { pause(); return; }
          if (source.failed) sources.requestPlay(card.current, true);
          else setWantPlay(true);
        }}
        onDoubleClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
        }}
      >
        {source.failed ? <OutlineIcon name="alert" inheritColor />
          : <OutlineIcon name={wantPlay ? 'pause' : 'play'} variant="rounded" inheritColor />}
      </button>}
    </VideoFrame></PreviewSlot>
    {caption}
  </ResultCard>;
}
