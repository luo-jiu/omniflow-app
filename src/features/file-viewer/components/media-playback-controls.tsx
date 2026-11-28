import { Button } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';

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
  const seek = seekSeconds !== undefined;
  const backLabel = seek ? `后退 ${seekSeconds} 秒` : '上一首';
  const forwardLabel = seek ? `前进 ${seekSeconds} 秒` : '下一首';
  const playbackLabel = playing ? '暂停' : '播放';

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
