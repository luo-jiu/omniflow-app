import React, { useState } from 'react';
import { useI18n } from '@/shared/i18n/react';
import { useMediaRegistry } from '@/hooks/useMediaRegistry';
import OutlineIcon from '@/components/ui/outline-icon';
import styled from 'styled-components';
import { IconMusic, IconVideoStroked, IconPlay, IconPause, IconExternalOpenStroked, IconClose } from '@douyinfe/semi-icons';
import type { MediaEntry, MediaRegistryAPI } from '@/contexts/media-registry.context';
import {
  normalizeMediaTime,
  resolveProgressPercentFromTime,
  useSmoothMediaDisplayTimes,
} from './use-smooth-media-display-times';

const PopoverWrapper = styled.div`
  width: 368px;
  max-width: 100%;
  max-height: min(540px, 80vh);
  overflow-y: auto;
  padding: 8px;
`;

const PopoverHeader = styled.div`
  padding: 2px 4px 8px;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;

  .heading {
    font-size: 12px;
    color: var(--app-text);
    font-weight: 650;
  }

  .count {
    font-size: 10px;
    color: var(--app-text-muted);
    font-variant-numeric: tabular-nums;
  }
`;

const EntryRow = styled.div`
  position: relative;
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) auto 28px;
  grid-template-rows: auto auto auto;
  column-gap: 10px;
  row-gap: 5px;
  padding: 11px 12px 9px 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--app-bg-elevated) 82%, transparent);
  transition: border-color 0.12s ease, background 0.12s ease;

  & + & {
    margin-top: 6px;
  }

  &:hover {
    border-color: color-mix(in srgb, #22d3ee 36%, var(--app-border));
    background: color-mix(in srgb, #22d3ee 6%, var(--app-bg-elevated));
  }

  .kind-icon {
    grid-column: 1;
    grid-row: 1 / span 3;
    align-self: center;
    flex-shrink: 0;
    width: 42px;
    height: 32px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--app-text) 8%, transparent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--app-text-muted);
    font-size: 15px;
    overflow: hidden;
  }

  .kind-icon:has(> .thumbnail) {
    border-radius: var(--app-radius-small);
  }

  .thumbnail {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  &.is-playing .kind-icon {
    color: #22d3ee;
    background: color-mix(in srgb, #22d3ee 15%, transparent);
  }

  .title {
    grid-column: 2;
    grid-row: 1;
    min-width: 0;
    padding-right: 10px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--app-text);
  }

  .meta {
    grid-column: 2;
    grid-row: 2;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    line-height: 1;
    color: var(--app-text-muted);
  }

  .status-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--app-text-muted) 65%, transparent);
  }

  &.is-playing .status-dot {
    background: #22d3ee;
    box-shadow: 0 0 8px color-mix(in srgb, #22d3ee 55%, transparent);
  }

  .progress-row {
    grid-column: 2 / span 3;
    grid-row: 3;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .progress-track {
    flex: 1;
    min-width: 0;
    height: 14px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: transparent;
    cursor: pointer;
    display: flex;
    align-items: center;
  }

  .progress-bar {
    display: block;
    width: 100%;
    height: 3px;
    border-radius: inherit;
    background: color-mix(in srgb, var(--app-text) 12%, transparent);
    overflow: hidden;
  }

  .progress-fill {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: #22d3ee;
    transition: width 0.18s ease;
  }

  .time-text {
    flex-shrink: 0;
    min-width: 68px;
    text-align: right;
    font-size: 10px;
    line-height: 1;
    color: var(--app-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .transport {
    grid-column: 3;
    grid-row: 1 / span 2;
    align-self: center;
    display: flex;
    gap: 3px;
  }

  .artist-album {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .toggle-btn {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: color-mix(in srgb, var(--app-text) 7%, transparent);
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 14px;
  }

  .toggle-btn:hover {
    background: color-mix(in srgb, var(--app-text) 12%, transparent);
    color: var(--app-text);
  }

  .toggle-btn.is-playing {
    background: color-mix(in srgb, #22d3ee 16%, transparent);
    color: #22d3ee;
  }

  .toggle-btn.is-playing:hover {
    background: color-mix(in srgb, #22d3ee 22%, transparent);
    color: #67e8f9;
  }

  .jump-btn {
    grid-column: 4;
    grid-row: 1 / span 2;
    align-self: center;
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    border-radius: 8px;
    border: none;
    background: color-mix(in srgb, var(--app-text) 7%, transparent);
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 14px;
    transform: translateX(-2px);
  }

  .jump-btn:hover {
    background: color-mix(in srgb, var(--app-text) 12%, transparent);
    color: var(--app-text);
  }

  .dismiss-btn {
    position: absolute;
    top: 1px;
    right: 1px;
    width: 18px;
    height: 18px;
    border-radius: 999px;
    border: none;
    background: transparent;
    color: var(--app-text-muted);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    font-size: 11px;
    line-height: 1;
    opacity: 0;
    transition: opacity 0.12s ease, background 0.12s ease, color 0.12s ease;

    svg {
      width: 11px;
      height: 11px;
    }
  }

  &:hover .dismiss-btn,
  .dismiss-btn:focus-visible {
    opacity: 1;
  }

  .dismiss-btn:hover {
    background: color-mix(in srgb, var(--app-text) 10%, transparent);
    color: var(--app-text);
  }
`;

const GroupBlock = styled.div`
  & + & {
    margin-top: 8px;
  }

  .group-title {
    padding: 4px 3px 5px;
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
    line-height: 1;
    color: var(--app-text-muted);
  }

  .group-title::after {
    content: '';
    flex: 1;
    height: 1px;
    background: color-mix(in srgb, var(--app-border) 78%, transparent);
  }
`;

const EmptyHint = styled.div`
  padding: 12px 14px;
  text-align: center;
  font-size: 12px;
  color: var(--app-text-muted);
`;

interface MediaHubPopoverProps {
  entries: MediaEntry[];
  onActivate: (entry: MediaEntry) => void;
  controls?: Pick<MediaRegistryAPI, 'play' | 'pause' | 'seek' | 'nextTrack' | 'previousTrack' | 'dismiss'>;
}

function formatMediaTime(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value) || value < 0) return '--:--';
  const normalized = Math.floor(value);
  const hours = Math.floor(normalized / 3600);
  const minutes = Math.floor((normalized % 3600) / 60);
  const seconds = normalized % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function resolveSeekTime(start: number, end: number, event: React.MouseEvent<HTMLButtonElement>) {
  if (!Number.isFinite(end) || end <= start) return null;
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0) return null;
  const offsetX = Math.min(Math.max(event.clientX - rect.left, 0), rect.width);
  return start + (offsetX / rect.width) * (end - start);
}

function seekVideoPreviewFrame(video: HTMLVideoElement) {
  if (!Number.isFinite(video.duration) || video.duration <= 0.6 || video.currentTime >= 0.05) return;
  try {
    video.currentTime = 0.5;
  } catch {
    // Preview-only video elements can keep their fallback frame if seeking is unsupported.
  }
}

function MediaCover({ entry }: { entry: MediaEntry }) {
  const [failed, setFailed] = useState(false);
  if (entry.thumbnailUrl && !failed) {
    return <img src={entry.thumbnailUrl} alt="" referrerPolicy="no-referrer" className="thumbnail" onError={() => setFailed(true)} />;
  }
  if (entry.kind === 'video' && entry.previewUrl) {
    return (
      <video
        src={entry.previewUrl}
        preload="metadata"
        muted
        playsInline
        aria-hidden
        className="thumbnail"
        onLoadedMetadata={(event) => seekVideoPreviewFrame(event.currentTarget)}
      />
    );
  }
  return entry.kind === 'audio' ? <IconMusic /> : <IconVideoStroked />;
}

const MediaHubPopover: React.FC<MediaHubPopoverProps> = ({ entries, onActivate, controls }) => {
  const { t } = useI18n();
  const workspaceRegistry = useMediaRegistry();
  const registry = controls ?? workspaceRegistry;
  const displayTimes = useSmoothMediaDisplayTimes(entries);
  const groups = entries.length <= 4 ? [{ key: 'all', entries }] : [
    { key: 'audio', entries: entries.filter(entry => entry.kind === 'audio') },
    { key: 'video', entries: entries.filter(entry => entry.kind === 'video') },
  ].filter(group => group.entries.length);
  const kindLabel = (kind: string) => kind === 'audio' ? t('media.hub.audio') : t('media.video.title');

  if (entries.length === 0) {
    return (
      <PopoverWrapper>
        <EmptyHint>{t('media.hub.empty')}</EmptyHint>
      </PopoverWrapper>
    );
  }

  return (
    <PopoverWrapper>
      <PopoverHeader>
        <span className="heading">{t('media.hub.title')}</span>
        <span className="count">{t('media.hub.count', { count: entries.length })}</span>
      </PopoverHeader>
      {groups.map(group => (
        <GroupBlock key={group.key}>
          {group.key !== 'all' && <div className="group-title">{kindLabel(group.key)} {group.entries.length}</div>}
          {group.entries.map((entry) => {
            const displayTime = displayTimes[entry.entryId] ?? normalizeMediaTime(entry.currentTime);
            const seekStart = entry.seekStart ?? 0;
            const seekEnd = (entry.source === 'browser' ? entry.seekEnd : entry.duration) ?? 0;
            const progressPercent = resolveProgressPercentFromTime(displayTime - seekStart, seekEnd - seekStart);
            const description = [entry.artist, entry.album].filter(Boolean).join(' · ');
            return (
              <EntryRow
                key={entry.entryId}
                className={entry.isPlaying ? 'is-playing' : ''}
                title={entry.title}
              >
                <span className="kind-icon">
                  <MediaCover key={entry.thumbnailUrl} entry={entry} />
                </span>
                <span className="title">{entry.title}</span>
                <span className="meta">
                  <span className="status-dot" />
                  <span className="artist-album" title={description}>{description || kindLabel(entry.kind)}</span>
                  <span>{entry.isPlaying ? t('media.hub.playing') : t('media.hub.paused')}</span>
                </span>
                <div className="transport">
                  {entry.hasPreviousTrack && (
                    <button className="toggle-btn" type="button" title={t('media.playback.previous')}
                      onClick={() => registry.previousTrack(entry.entryId)}>
                      <OutlineIcon name="skip-back" inheritColor />
                    </button>
                  )}
                  <button
                    type="button"
                    className={`toggle-btn ${entry.isPlaying ? 'is-playing' : ''}`}
                    onClick={() => entry.isPlaying ? registry.pause(entry.entryId) : void registry.play(entry.entryId)}
                    title={entry.isPlaying ? t('media.playback.pause') : t('media.playback.play')}
                  >
                    {entry.isPlaying ? <IconPause /> : <IconPlay />}
                  </button>
                  {entry.hasNextTrack && (
                    <button className="toggle-btn" type="button" title={t('media.playback.next')}
                      onClick={() => registry.nextTrack(entry.entryId)}>
                      <OutlineIcon name="skip-forward" inheritColor />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="jump-btn"
                  onClick={() => onActivate(entry)}
                  title={t('media.hub.return')}
                  aria-label={t('media.hub.return')}
                >
                  <IconExternalOpenStroked />
                </button>
                <button
                  type="button"
                  className="dismiss-btn"
                  onClick={() => registry.dismiss(entry.entryId)}
                  title={t('media.hub.remove')}
                  aria-label={t('media.hub.remove')}
                >
                  <IconClose />
                </button>
                {(entry.source !== 'browser' || seekEnd > seekStart) && <div className="progress-row">
                  <button
                    type="button"
                    className="progress-track"
                    onClick={(event) => {
                      const seekTime = resolveSeekTime(seekStart, seekEnd, event);
                      if (seekTime !== null) {
                        registry.seek(entry.entryId, seekTime);
                      }
                    }}
                    title={t('media.hub.seek')}
                  >
                    <span className="progress-bar">
                      <span className="progress-fill" style={{ width: `${progressPercent}%` }} />
                    </span>
                  </button>
                  <span className="time-text">
                    {formatMediaTime(displayTime)} / {formatMediaTime(entry.duration ?? entry.seekEnd)}
                  </span>
                </div>}
              </EntryRow>
            );
          })}
        </GroupBlock>
      ))}
    </PopoverWrapper>
  );
};

export default MediaHubPopover;
