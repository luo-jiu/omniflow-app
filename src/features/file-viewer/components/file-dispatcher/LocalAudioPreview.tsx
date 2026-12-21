import { useState } from 'react';
import styled from 'styled-components';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import { useGlobalAudioPlayback } from '../../hooks/useGlobalAudioPlayback';
import { MediaPlaybackControls } from '../media-playback-controls';
import { MediaVolumeControl } from '../media-volume-control';

const Player = styled.section`
  width: min(420px, calc(100% - 32px));
  margin: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  text-align: center;
  color: var(--app-text);

  .track-title { font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
  .track-time { color: var(--app-text-muted); font-size: 12px; font-variant-numeric: tabular-nums; }
  .track-controls { display: flex; align-items: center; justify-content: center; gap: 12px; flex-wrap: wrap; }
`;

function clock(seconds: number) {
  const parts = [Math.floor(seconds / 60) % 60, Math.floor(seconds) % 60];
  if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
  return parts.map(part => String(part).padStart(2, '0')).join(':');
}

export function LocalAudioPreview({ name, url, libraryId, tabId }: {
  name: string; url: string; libraryId: number | null; tabId: string;
}) {
  const { t } = useI18n();
  const { playerState, isOwnedSource, ensureSource, play, pause, seekBy, seekTo, getPlayerState,
    setMuted, setVolume } = useGlobalAudioPlayback({ ownerKey: tabId, libraryId, tabId });
  const [failed, setFailed] = useState(false);
  const current = isOwnedSource && playerState.src === url;
  const time = current ? playerState.currentTime : 0;
  const duration = current ? playerState.duration : 0;
  const playing = current && playerState.isPlaying;
  const toggle = () => {
    if (playing) return pause();
    setFailed(false);
    if (!current) ensureSource(url, name);
    void play().catch(() => {
      if (getPlayerState().src === url) setFailed(true);
    });
  };
  return <Player>
    <div><OutlineIcon name="music" inheritColor /></div>
    <div className="track-title">{name}</div>
    {failed && <div role="alert">{t('media.playback.playFailed')}</div>}
    <AdjustmentSlider min={0} max={duration} value={time} step={0.1} disabled={!duration}
      aria-label={t('viewer.dispatcher.localAudioProgress')} aria-valuetext={clock(time)}
      onChange={event => seekTo(event.currentTarget.valueAsNumber)} />
    <div className="track-time">{clock(time)} / {duration ? clock(duration) : '–:–'}</div>
    <div className="track-controls">
      <MediaPlaybackControls className="track-controls" playing={playing} seekSeconds={5}
        backDisabled={!duration} forwardDisabled={!duration}
        onToggle={toggle} onBack={() => seekBy(-5)} onForward={() => seekBy(5)} />
      <MediaVolumeControl volume={playerState.volume} muted={playerState.isMuted}
        onMutedChange={setMuted} onVolumeChange={setVolume} />
    </div>
  </Player>;
}
