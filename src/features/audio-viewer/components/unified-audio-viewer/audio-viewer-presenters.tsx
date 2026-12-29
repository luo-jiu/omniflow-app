import React, { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { IconMusic } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { useI18n } from '@/shared/i18n/react';
import {
  resolveFocusedTimedTextCueIndex,
  resolveTimedTextCueSweepPercent,
  type TimedTextCue,
} from '@/features/file-viewer/timed-text/subtitle';
import type { AudioPlayerTheme } from './audio-theme-preferences';

const CoverFrame = styled.div`
  width: 100%;
  height: 100%;
  border-radius: var(--app-radius-small);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  color: color-mix(in srgb, var(--semi-color-primary) 74%, var(--semi-color-text-1));
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--semi-color-primary-light-default) 66%, var(--semi-color-bg-1)), var(--semi-color-fill-0));

  img {
    width: 100%;
    height: 100%;
    display: block;
    object-fit: cover;
  }

  &.is-empty {
    color: transparent;
    background: color-mix(in srgb, var(--semi-color-fill-0) 38%, transparent);
    box-shadow: none;
  }
`;

export const AudioCover: React.FC<{
  coverUrl?: string | null;
  title: string;
  className?: string;
  showPlaceholder?: boolean;
}> = ({ coverUrl, title, className, showPlaceholder = true }) => {
  const [failedUrl, setFailedUrl] = useState<string>();
  const src = coverUrl && coverUrl !== failedUrl ? coverUrl : undefined;
  return (
    <CoverFrame className={`audio-cover ${src ? '' : 'is-empty'} ${className || ''}`}>
      {src ? (
        <img src={src} alt={title} draggable={false} onError={() => setFailedUrl(src)} />
      ) : showPlaceholder ? (
        <IconMusic />
      ) : null}
    </CoverFrame>
  );
};

export const AudioPlayerBrief: React.FC<{
  archiveMode: boolean;
  bareAudioMode: boolean;
  coverUrl?: string | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onContextMenu?: React.MouseEventHandler;
  artist?: string | null;
  title?: string | null;
}> = ({ archiveMode, bareAudioMode, coverUrl, expanded, onToggleExpanded, onContextMenu, artist, title }) => {
  const { t } = useI18n();
  const toggleLabel = expanded ? t('viewer.audio.collapse') : t('viewer.audio.expand');
  const cover = (
    <>
      <AudioCover coverUrl={coverUrl} title={title || t('media.hub.audio')} className="mini" showPlaceholder={!bareAudioMode} />
      {!bareAudioMode && (
        <span className="player-cover-toggle" aria-hidden="true">
          <OutlineIcon name={expanded ? 'chevron-down' : 'chevron-up'} inheritColor />
        </span>
      )}
    </>
  );
  const track = (
    <div className="player-track">
      <span className="player-title" title={title || ''}>{title || t('viewer.audio.selectSong')}</span>
      {artist && <span className="player-artist" title={artist}>{artist}</span>}
    </div>
  );

  if (archiveMode) {
    return (
      <div className="player-brief" onContextMenu={onContextMenu}>
        <button
          type="button"
          className="player-cover-trigger"
          onClick={onToggleExpanded}
          title={toggleLabel}
          aria-label={toggleLabel}
          aria-expanded={expanded}
        >
          {cover}
        </button>
        {track}
      </div>
    );
  }

  return (
    <button
      type="button"
      className="player-brief"
      disabled={bareAudioMode}
      onContextMenu={onContextMenu}
      onClick={bareAudioMode ? undefined : onToggleExpanded}
      title={bareAudioMode ? title || undefined : toggleLabel}
      aria-label={bareAudioMode ? title || '当前音频' : toggleLabel}
    >
      <span className="player-cover-trigger">{cover}</span>
      {track}
    </button>
  );
};

export const ExpandedLyricsRoller: React.FC<{
  theme?: AudioPlayerTheme;
  currentAudioUrl: string | null;
  currentTime: number;
  duration: number;
  getPlayerState: () => { src: string | null; currentTime: number };
  isOwnedSource: boolean;
  isPlaying: boolean;
  onLyricJump: (cue: TimedTextCue) => void;
  subtitleCues: TimedTextCue[];
  subtitleError: string | null;
  emptyText?: string;
}> = React.memo(({
  theme,
  currentAudioUrl,
  currentTime,
  duration,
  getPlayerState,
  isOwnedSource,
  isPlaying,
  onLyricJump,
  subtitleCues,
  subtitleError,
  emptyText,
}) => {
  const { t } = useI18n();
  const lyricsStageRef = useRef<HTMLDivElement | null>(null);
  const host = useViewerLayoutWindow();
  const focusedLyricLineRef = useRef<HTMLButtonElement | null>(null);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [lyricDisplayTime, setLyricDisplayTime] = useState(currentTime);
  const focusedLyricIndex = useMemo(
    () => resolveFocusedTimedTextCueIndex(subtitleCues, lyricDisplayTime),
    [lyricDisplayTime, subtitleCues],
  );

  useEffect(() => {
    const stage = lyricsStageRef.current;
    if (!stage) return;
    if (focusedLyricIndex < 0) {
      stage.scrollTo({ top: 0, behavior: 'auto' });
      stage.style.removeProperty('--audio-lyrics-tail-space');
      setHasScrolled(false);
      return;
    }
    const lineEl = focusedLyricLineRef.current;
    if (!lineEl) return;
    const player = stage.closest('.expanded-player');
    // The rotating label's bounding box changes with its angle. Use its stable frame.
    const cover = player?.querySelector<HTMLElement>('.audio-art');
    let frame = 0;
    let lastHeight = stage.clientHeight;
    let lastWidth = stage.clientWidth;
    const alignFocusedLine = () => {
      if (stage.clientHeight <= 0) return;
      // Follow the animated viewport directly. Repeated smooth scrolls would
      // chase a moving target and keep drifting after the controls return.
      const resizing = lastHeight !== stage.clientHeight || lastWidth !== stage.clientWidth;
      lastHeight = stage.clientHeight;
      lastWidth = stage.clientWidth;
      const stageBounds = stage.getBoundingClientRect();
      const stageTop = stageBounds.top + stage.clientTop;
      const line = lineEl.getBoundingClientRect();
      const lineCenter = line.top - stageTop + stage.scrollTop + line.height / 2;
      const coverBounds = cover?.getBoundingClientRect();
      const lineInset = Math.min(line.height / 2, stage.clientHeight / 2);
      // Side-by-side lyrics follow the cover's visual center; stacked layouts follow mid-stage.
      const anchor = coverBounds && coverBounds.height > 0 && coverBounds.right <= stageBounds.left
        ? Math.min(stage.clientHeight - lineInset, Math.max(lineInset, coverBounds.top + coverBounds.height / 2 - stageTop))
        : stage.clientHeight / 2;
      stage.style.setProperty('--audio-lyrics-tail-space', `${stage.clientHeight - anchor}px`);
      // Keep opening lines at the top until the highlight reaches the following anchor.
      const top = Math.max(0, lineCenter - anchor);
      if (Math.abs(stage.scrollTop - top) < 0.5) return;
      stage.scrollTo({
        top,
        behavior: resizing || host.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    };
    const scheduleAlignment = () => {
      host.cancelAnimationFrame(frame);
      frame = host.requestAnimationFrame(alignFocusedLine);
    };
    scheduleAlignment();
    const observer = new host.ResizeObserver(scheduleAlignment);
    observer.observe(stage);
    observer.observe(lineEl);
    if (player) observer.observe(player);
    if (cover) observer.observe(cover);
    return () => {
      host.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [focusedLyricIndex, host, subtitleCues, theme]);

  useEffect(() => {
    if (isOwnedSource && isPlaying) return;
    setLyricDisplayTime(currentTime);
  }, [currentTime, isOwnedSource, isPlaying]);

  useEffect(() => {
    if (!isOwnedSource || !isPlaying || subtitleCues.length === 0) return;
    let frameId = 0;
    const tick = () => {
      const liveState = getPlayerState();
      const liveTime = liveState.src === currentAudioUrl ? liveState.currentTime : 0;
      const nextTime = duration > 0 ? Math.min(liveTime, duration) : liveTime;
      setLyricDisplayTime(Number.isFinite(nextTime) ? Math.max(nextTime, 0) : 0);
      frameId = host.requestAnimationFrame(tick);
    };
    frameId = host.requestAnimationFrame(tick);
    return () => host.cancelAnimationFrame(frameId);
  }, [
    currentAudioUrl,
    duration,
    getPlayerState,
    host,
    isOwnedSource,
    isPlaying,
    subtitleCues.length,
  ]);

  return (
    <div
      ref={lyricsStageRef}
      className="lyrics-stage"
      data-scrolled={hasScrolled}
      onScroll={event => setHasScrolled(event.currentTarget.scrollTop > 0.5)}
    >
      {subtitleCues.length === 0 ? (
        <p className="lyric-line muted">{subtitleError || emptyText || t('viewer.audio.noTrackLyrics')}</p>
      ) : (
        <div className="lyric-roller" role="list" aria-label={t('viewer.audio.lyrics')}>
          {subtitleCues.flatMap((cue, cueIndex) => {
            const isFocused = cueIndex === focusedLyricIndex;
            return cue.lines.map((line, lineIndex) => {
              const sweepPercent = isFocused
                ? resolveTimedTextCueSweepPercent(cue, lineIndex, lyricDisplayTime)
                : 0;
              return (
                <button
                  key={`${cue.id}-${lineIndex}`}
                  ref={isFocused && lineIndex === 0 ? focusedLyricLineRef : undefined}
                  type="button"
                  role="listitem"
                  className={`lyric-line ${isFocused ? 'is-focus' : ''}`}
                  style={{ '--lyric-progress': `${sweepPercent}%` } as React.CSSProperties}
                  onClick={() => onLyricJump(cue)}
                  title={t('viewer.audio.jumpToLyric')}
                >
                  {line}
                </button>
              );
            });
          })}
        </div>
      )}
    </div>
  );
});
