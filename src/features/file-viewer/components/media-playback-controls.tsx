import { Button } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';

const Controls = styled.div`
  && .media-transport-button {
    flex: none;
    width: 32px;
    min-width: 32px;
    height: 32px;
    padding: 0;
  }

  && .media-transport-button.play-main {
    width: 36px;
    min-width: 36px;
    height: 36px;
  }
`;

interface MediaPlaybackControlsProps {
  className: string;
  playing: boolean;
  onToggle: () => void;
  onBack: () => void;
  onForward: () => void;
  seekSeconds?: number;
  backDisabled?: boolean;
  forwardDisabled?: boolean;
  toggleDisabled?: boolean;
}

export function MediaPlaybackControls({
  className,
  playing,
  onToggle,
  onBack,
  onForward,
  seekSeconds,
  backDisabled,
  forwardDisabled,
  toggleDisabled,
}: MediaPlaybackControlsProps) {
  const { t } = useI18n();
  const seek = seekSeconds !== undefined;
  const backLabel = seek ? t('media.playback.rewind', { seconds: seekSeconds }) : t('media.playback.previous');
  const forwardLabel = seek ? t('media.playback.forward', { seconds: seekSeconds }) : t('media.playback.next');
  const playbackLabel = playing ? t('media.playback.pause') : t('media.playback.play');

  return (
    <Controls className={className}>
      <Button
        className="media-transport-button"
        icon={<OutlineIcon name={seek ? 'rewind' : 'skip-back'} variant="rounded" inheritColor />}
        theme="borderless"
        disabled={backDisabled}
        title={backLabel}
        aria-label={backLabel}
        onClick={onBack}
      />
      <Button
        className="media-transport-button play-main"
        icon={<OutlineIcon name={playing ? 'pause' : 'play'} variant="rounded" inheritColor />}
        theme="borderless"
        disabled={toggleDisabled}
        title={playbackLabel}
        aria-label={playbackLabel}
        onClick={onToggle}
      />
      <Button
        className="media-transport-button"
        icon={<OutlineIcon name={seek ? 'fast-forward' : 'skip-forward'} variant="rounded" inheritColor />}
        theme="borderless"
        disabled={forwardDisabled}
        title={forwardLabel}
        aria-label={forwardLabel}
        onClick={onForward}
      />
    </Controls>
  );
}
