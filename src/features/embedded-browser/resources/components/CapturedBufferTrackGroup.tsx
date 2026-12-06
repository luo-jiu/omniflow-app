import React from 'react';
import OutlineIcon, { type OutlineIconName } from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { getCapturedTrackRole } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { findMergeableResourcePair, type EmbeddedBrowserResourceSection } from '../model/embedded-browser-resource.presentation';
import { formatBufferedBytes, formatCaptureProcessingError } from '../model/embedded-browser-resource-display';
import { openCapturedResource } from '../services/embedded-browser-resource-download-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

type Props = {
  section: EmbeddedBrowserResourceSection;
  disabled: boolean;
  lastSegmentOnly: boolean;
  onSave: (trackId: string, audioTrackId?: string) => void;
  onSaveToLibrary?: (trackId: string, audioTrackId?: string) => void;
};

function TrackAction({ icon, label, disabled, onClick }: {
  icon: OutlineIconName; label: string; disabled: boolean; onClick: () => void;
}) {
  return <button type="button" className="resource-track-action" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    <OutlineIcon name={icon} inheritColor />
  </button>;
}

const codecNames = new Map([
  ['av01', 'AV1'], ['avc1', 'H.264'], ['avc3', 'H.264'], ['hev1', 'HEVC'], ['hvc1', 'HEVC'],
  ['vp09', 'VP9'], ['vp9', 'VP9'], ['vp8', 'VP8'], ['opus', 'Opus'],
  ['mp4a.40.2', 'AAC'], ['mp4a.40.5', 'HE-AAC'], ['mp4a.40.29', 'HE-AAC v2'], ['mp4a.40.34', 'MP3'],
]);

function trackFormat(mime = '') {
  const container = mime.split(';', 1)[0].trim().split('/')[1]?.toUpperCase();
  const codecs = /\bcodecs\s*=\s*["']?([^"';]+)/i.exec(mime)?.[1].split(',').map(value => {
    const codec = value.trim().toLowerCase();
    return codecNames.get(codec) ?? codecNames.get(codec.split('.')[0]) ?? codec;
  });
  return [container, ...(codecs || [])].filter(Boolean).join(' · ');
}

export default function CapturedBufferTrackGroup({ section, disabled, lastSegmentOnly, onSave, onSaveToLibrary }: Props) {
  const { t, locale } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const [previewing, setPreviewing] = React.useState(false);
  const [choice, setChoice] = React.useState<{ video?: string; audio?: string }>({});
  const fieldId = React.useId();
  const tracks = section.items;
  const video = tracks.filter(track => getCapturedTrackRole(track) === 'video');
  const audio = tracks.filter(track => getCapturedTrackRole(track) === 'audio');
  const grouped = Boolean(tracks[0]?.mseGroupId && video.length && audio.length);
  const selected = (items: EmbeddedBrowserCapturedResource[], id?: string) => items.length === 1 ? items[0] : items.find(item => item.id === id);
  const selectedVideo = selected(video, choice.video);
  const selectedAudio = selected(audio, choice.audio);
  const pair = selectedVideo?.contentLength && selectedAudio?.contentLength
    ? findMergeableResourcePair([selectedVideo, selectedAudio]) : null;
  const single = tracks.length === 1 ? tracks[0] : undefined;
  const outputTrack = pair?.video ?? (single?.mseWriteFailure || (single?.ump && !single.mseComplete) ? undefined : single);
  const heading = section.player ? t('capture.section.playerTracks', { player: section.player }) : t(section.title);
  const trackNumbers = { audio: 0, video: 0 };
  async function preview(track: EmbeddedBrowserCapturedResource) {
    setPreviewing(true);
    try {
      await openCapturedResource(track, feedback);
    } catch {
      feedback.toast.error(t('capture.card.previewFailed'));
    } finally {
      setPreviewing(false);
    }
  }

  return <section className="resource-toolkit-track-group" aria-labelledby={fieldId}>
    <h4 id={fieldId}>{tracks[0]?.ump ? t('capture.ump.group', { heading }) : heading}</h4>
    <ul className="resource-track-list">
      {tracks.map((track, index) => {
        const role = getCapturedTrackRole(track);
        const title = t(role === 'audio' ? 'capture.card.audioTrack' : role === 'video' ? 'capture.card.videoTrack' : 'capture.card.bufferedTrack');
        const sameRole = role === 'video' ? video : audio;
        const selectable = grouped && role && sameRole.length > 1;
        const trackName = role && sameRole.length > 1
          ? t('capture.toolkit.numberedTrack', { role: title, number: ++trackNumbers[role] })
          : title;
        const descriptionId = fieldId + '-' + index;
        const writeFailure = track.mseWriteFailure;
        const inactive = disabled || !track.contentLength || Boolean(writeFailure) || Boolean(track.ump && !track.mseComplete);
        return <li className="resource-toolkit-track" key={track.id}>
          <div className="resource-track-info">
            <div className="resource-track-name">
              {selectable && role
                ? <input type="radio" name={fieldId + role} checked={choice[role] === track.id}
                    aria-label={t('capture.toolkit.trackChoice', { role: trackName })} aria-describedby={descriptionId} disabled={inactive}
                    onChange={() => setChoice(current => ({ ...current, [role]: track.id }))} />
                : <OutlineIcon name={role === 'audio' ? 'file-audio' : role === 'video' ? 'file-video' : 'file-generic'} inheritColor />}
              <span>{track.ump ? `${trackName} · ${track.ump.itag}` : trackName}</span>
            </div>
            <div id={descriptionId} className="resource-track-description">
              {track.ump && <span>{t(track.ump.total ? 'capture.ump.progress' : 'capture.ump.received',
                { received: track.ump.received, total: track.ump.total ?? 0 })}</span>}
              <span className="resource-track-size">{formatBufferedBytes(track.contentLength, locale)}</span>
              {track.mimeType && <span className="resource-track-format" title={track.mimeType}>{trackFormat(track.mimeType)}</span>}
            </div>
          </div>
          <div className="resource-track-actions" role="group" aria-label={trackName}>
            <TrackAction icon="play" label={t('capture.card.preview')} disabled={inactive || previewing} onClick={() => void preview(track)} />
            {!single && <>
              <TrackAction icon="download" label={t(lastSegmentOnly ? 'capture.toolkit.saveLastSegment' : 'capture.toolkit.saveTrack')}
                disabled={inactive} onClick={() => onSave(track.id)} />
              {onSaveToLibrary && <TrackAction icon="move" label={t('capture.toolkit.saveToLibrary')} disabled={inactive}
                onClick={() => onSaveToLibrary(track.id)} />}
            </>}
          </div>
          {track.ump?.issue && !writeFailure && <p className="resource-track-write-error" role="alert">{t(track.ump.issue === 'limit' ? 'capture.ump.pendingLimit' : 'capture.ump.invalid')}</p>}
          {writeFailure && <p className="resource-track-write-error" role="alert">
            {formatCaptureProcessingError(writeFailure.code, locale, t('capture.toolkit.spoolWriteFailed'))}
          </p>}
        </li>;
      })}
    </ul>
    {(grouped || single) && <div className="resource-track-destinations">
      {lastSegmentOnly && <small className="resource-track-scope">{t('capture.toolkit.stripHeaders')}</small>}
      {onSaveToLibrary && <button type="button" className="resource-card-btn primary"
        disabled={disabled || !outputTrack?.contentLength} onClick={() => outputTrack && onSaveToLibrary(outputTrack.id, pair?.audio.id)}>
        {t(grouped ? 'capture.toolkit.mergeToLibrary' : 'capture.toolkit.saveToLibrary')}
      </button>}
      <button type="button" className="resource-card-btn" disabled={disabled || !outputTrack?.contentLength}
        onClick={() => outputTrack && onSave(outputTrack.id, pair?.audio.id)}>
        {t(grouped ? 'capture.toolkit.merge' : 'capture.toolkit.saveLocal')}
      </button>
    </div>}
  </section>;
}
