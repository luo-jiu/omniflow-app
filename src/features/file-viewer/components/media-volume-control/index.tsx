import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { MediaVolumeControlWrapper } from './style';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

interface MediaVolumeControlProps {
  className?: string;
  muted: boolean;
  volume: number;
  onMutedChange: (muted: boolean) => void;
  onVolumeChange: (volume: number) => void;
}

export const MediaVolumeControl: React.FC<MediaVolumeControlProps> = ({
  className,
  muted,
  volume,
  onMutedChange,
  onVolumeChange,
}) => {
  const { locale, t } = useI18n();
  const displayedVolume = muted ? 0 : Math.min(Math.max(volume, 0), 1);
  const percentage = Math.round(displayedVolume * 100);
  const displayedPercentage = getNumberFormatter(locale, { style: 'percent' }).format(percentage / 100);
  const volumeLabel = muted ? t('media.playback.unmute') : t('media.playback.mute');

  return (
    <MediaVolumeControlWrapper
      className={className}
      style={{ '--media-volume-progress': `${percentage}%` } as React.CSSProperties}
    >
      <Button
        className="media-volume-toggle"
        icon={<OutlineIcon name={displayedVolume === 0 ? 'muted' : displayedVolume < 0.5 ? 'volume-low' : 'volume-high'} variant="rounded" inheritColor />}
        theme="borderless"
        size="small"
        onClick={() => onMutedChange(!muted)}
        title={volumeLabel}
        aria-label={volumeLabel}
      />
      <input
        className="media-volume-range"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={displayedVolume}
        onChange={(event) => onVolumeChange(Number(event.target.value))}
        aria-label={t('media.playback.volume')}
        aria-valuetext={displayedPercentage}
      />
      <output className="media-volume-value" aria-live="off">{displayedPercentage}</output>
    </MediaVolumeControlWrapper>
  );
};
