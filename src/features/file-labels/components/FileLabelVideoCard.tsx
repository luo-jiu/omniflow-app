import { useCallback, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import type { VideoSourceUpdate, useFileLabelVideoSources } from '../hooks/useFileLabelVideoSources';
import { PreviewSlot, ResultCard } from './file-label-results.styles';

const VideoFrame = styled.span`
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 16 / 9;
  video {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    border-radius: 3px;
  }
  .inline-video-control {
    position: absolute;
    inset: auto 0 0 auto;
    display: grid;
    place-items: center;
    width: 16px;
    aspect-ratio: 1;
    box-sizing: border-box;
    pointer-events: none;
    color: var(--app-text-secondary);
  }
  &[data-has-frame='true'] .inline-video-control {
    inset: 50% auto auto 50%;
    translate: -50% -50%;
    width: clamp(18px, 32%, 28px);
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
  button:is(:hover, :focus-visible) &[data-has-frame='true'] .inline-video-control {
    background: rgb(0 0 0 / 76%);
  }
`;

type CardProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name'> & {
  nodeId: number;
  name: string;
  selected: boolean;
  caption: ReactNode;
  fallback: ReactNode;
  sources: ReturnType<typeof useFileLabelVideoSources>;
};

export function FileLabelVideoCard({ nodeId, name, selected, sources, fallback, caption, onKeyDown, ...props }: CardProps) {
  const card = useRef<HTMLButtonElement>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const position = useRef(0);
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
      if (!update.visible || update.failed) { pause(); setHasFrame(false); }
      setSource(update);
    });
  }, [sources, nodeId, pause]);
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
  const action = source.failed ? '重试视频预览' : wantPlay ? '暂停预览' : '播放预览';
  return <ResultCard {...props} ref={card} type="button" data-selected={selected} aria-pressed={wantPlay}
    aria-label={`${action} ${props['aria-label'] ?? name}`} title={`${action} ${name}`}
    onClick={event => {
      if (event.detail > 1 || !sources) return;
      event.currentTarget.focus({ preventScroll: true });
      if (wantPlay) { pause(); return; }
      sources.requestPlay(event.currentTarget, Boolean(source.failed));
      setWantPlay(true);
    }}
    onBlur={pause} onKeyDown={event => {
      if (event.key === 'Enter' || event.key === ' ') { if (event.repeat) event.preventDefault(); }
      else onKeyDown?.(event);
    }}>
    <PreviewSlot><VideoFrame data-has-frame={hasFrame}>
      {!hasFrame && <span className="file-label-preview-icon" aria-hidden="true">{fallback}</span>}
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
          setHasFrame(true);
        }} onEnded={pause} onPause={event => {
          if (event.currentTarget === video.current && event.currentTarget.paused) setWantPlay(false);
        }}
        onError={event => {
          if (event.currentTarget !== video.current || !card.current) return;
          sources.frameSettled(card.current);
          pause();
          setHasFrame(false);
          setSource({ visible: true, failed: true });
        }} />}
      <span className="inline-video-control" aria-hidden="true">
        <OutlineIcon name={source.failed ? 'rotate-right' : wantPlay ? 'pause' : 'play'} variant="rounded" inheritColor />
      </span>
    </VideoFrame></PreviewSlot>
    {caption}
  </ResultCard>;
}
