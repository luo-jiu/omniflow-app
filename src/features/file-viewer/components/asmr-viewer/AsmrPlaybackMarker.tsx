import styled, { keyframes } from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { interactiveItemStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';
import {
  ROUNDED_OUTLINE_ICON_SIZE,
  ROUNDED_OUTLINE_ICON_STROKE_WIDTH,
  ROUNDED_OUTLINE_ICON_VIEW_BOX,
} from '@/shared/rounded-outline-icons';

const waveMotion = keyframes`
  0%, 100% { transform: scaleY(0.55); }
  50% { transform: scaleY(1); }
`;

const Marker = styled.button`
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin-inline: -6px;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  cursor: pointer;
  color: var(--app-accent);
  ${interactiveItemStyles}

  &[data-animate='true'] line {
    transform-origin: center;
    animation: ${waveMotion} 700ms ease-in-out infinite;
  }

  &[data-animate='true'] line:nth-child(2) { animation-delay: -360ms; }
  &[data-animate='true'] line:nth-child(3) { animation-delay: -190ms; }

  @media (prefers-reduced-motion: reduce) {
    &[data-animate='true'] line { animation: none; }
  }
`;

export default function AsmrPlaybackMarker({
  playing,
  active,
  onToggle,
}: {
  playing: boolean;
  active: boolean;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const label = playing ? t('media.playback.pauseTrack') : t('media.playback.playTrack');
  return (
    <Marker type="button" aria-label={label} title={label} data-animate={playing && active}
      onClick={event => {
        event.stopPropagation();
        if (event.detail <= 1) onToggle();
      }}
      onDoubleClick={event => event.stopPropagation()}
    >
      {playing ? (
        <svg width={ROUNDED_OUTLINE_ICON_SIZE} height={ROUNDED_OUTLINE_ICON_SIZE}
          viewBox={ROUNDED_OUTLINE_ICON_VIEW_BOX} fill="none" stroke="currentColor"
          strokeWidth={ROUNDED_OUTLINE_ICON_STROKE_WIDTH} strokeLinecap="round" aria-hidden="true">
          <line x1="4" x2="4" y1="5" y2="11" vectorEffect="non-scaling-stroke" />
          <line x1="8" x2="8" y1="3" y2="13" vectorEffect="non-scaling-stroke" />
          <line x1="12" x2="12" y1="5" y2="11" vectorEffect="non-scaling-stroke" />
        </svg>
      ) : <OutlineIcon name="play" variant="rounded" inheritColor />}
    </Marker>
  );
}
