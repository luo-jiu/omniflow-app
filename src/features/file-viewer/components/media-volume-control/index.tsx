import React from 'react';
import { Button } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { CompactVolumeControl, MediaVolumeControlWrapper } from './style';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

interface MediaVolumeControlProps {
  className?: string;
  compact?: boolean;
  muted: boolean;
  volume: number;
  onMutedChange: (muted: boolean) => void;
  onVolumeChange: (volume: number) => void;
}

function focusRangeOnPopoverOpen(input: HTMLInputElement | null) {
  // Native popovers focus their autofocus descendant on each open, including after adoption into a secondary window.
  if (input) input.autofocus = true;
}

function CompactVolumeButton({ className, label, icon, children }: {
  className?: string; label: string; icon: React.ReactElement; children: React.ReactNode;
}) {
  const id = React.useId();
  const panel = React.useRef<HTMLDivElement>(null);
  const { focused } = useWorkspaceViewerInput();
  React.useLayoutEffect(() => {
    if (!focused && panel.current?.matches(':popover-open')) panel.current.hidePopover();
  }, [focused]);

  return (
    <CompactVolumeControl className={className}>
      <Button
        className="media-volume-trigger" theme="borderless" size="small" icon={icon}
        title={label} aria-label={label} aria-controls={id}
        {...{ popovertarget: id }}
      />
      <div ref={panel} id={id} {...{ popover: 'auto' }} className="media-volume-popover"
        role="group" aria-label={label}>
        {children}
      </div>
    </CompactVolumeControl>
  );
}

export const MediaVolumeControl: React.FC<MediaVolumeControlProps> = ({
  className,
  compact = false,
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
  const controlLabel = t('media.playback.volume');
  const icon = <OutlineIcon name={displayedVolume === 0 ? 'muted' : displayedVolume < 0.5 ? 'volume-low' : 'volume-high'} variant="rounded" inheritColor />;

  const controls = (
    <MediaVolumeControlWrapper
      className={compact ? undefined : className}
      style={{ '--media-volume-progress': `${percentage}%` } as React.CSSProperties}
    >
      <Button
        className="media-volume-toggle"
        icon={icon}
        theme="borderless"
        size="small"
        onClick={() => onMutedChange(!muted)}
        title={volumeLabel}
        aria-label={volumeLabel}
      />
      <input
        ref={compact ? focusRangeOnPopoverOpen : undefined}
        className="media-volume-range"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={displayedVolume}
        onChange={(event) => onVolumeChange(Number(event.target.value))}
        aria-label={controlLabel}
        aria-valuetext={displayedPercentage}
      />
      <output className="media-volume-value" aria-live="off">{displayedPercentage}</output>
    </MediaVolumeControlWrapper>
  );
  return compact
    ? <CompactVolumeButton className={className} label={controlLabel} icon={icon}>{controls}</CompactVolumeButton>
    : controls;
};
