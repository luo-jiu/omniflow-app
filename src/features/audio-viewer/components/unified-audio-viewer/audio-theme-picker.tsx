import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import styled from 'styled-components';
import { MenuContent } from '@/components/ui/menu-content';
import OutlineIcon from '@/components/ui/outline-icon';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useI18n } from '@/shared/i18n/react';
import { audioPlayerThemes, useAudioThemeMotion, type AudioPlayerTheme } from './audio-theme-preferences';

const Trigger = styled.button`
  ${workspaceToolbarIconButtonStyles}
`;

const ThemeMenu = styled(MenuContent)`
  position: fixed;
  inset: auto;
  position-anchor: auto;
  right: clamp(6px, anchor(right), calc(100vw - 194px));
  top: calc(anchor(bottom) + 6px);
  position-try-fallbacks: flip-block;
  width: 188px;
  min-width: 0;
  max-width: calc(100vw - 12px);
  max-height: calc(100vh - 12px);
  overflow-y: auto;
  margin: 0;
  padding: 5px;
  -webkit-app-region: no-drag;

  .menu-item {
    width: 100%;
    padding: 5px 8px;
    border: 0;
    font-size: 12px;
    text-align: left;
  }

  [role='separator'] {
    height: 1px;
    margin: 4px 6px;
    background: var(--app-border);
  }

  .motion-toggle {
    width: 24px;
    height: 14px;
    border-radius: 7px;
    background: var(--app-text-muted);
    &::after {
      content: '';
      display: block;
      margin: 2px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--app-accent-foreground);
    }
  }
  [aria-checked='true'] .motion-toggle {
    background: var(--app-accent);
    &::after { transform: translateX(10px); }
  }
`;

const Preview = styled.span`
  --start: var(--audio-primary, var(--app-accent));
  --end: var(--audio-secondary, var(--app-accent));
  position: relative;
  width: 34px;
  height: 23px;
  flex: none;
  overflow: hidden;
  border-radius: 5px;
  color: var(--app-text);
  background: linear-gradient(120deg,
    color-mix(in srgb, var(--start) 38%, var(--app-bg)),
    color-mix(in srgb, var(--end) 14%, var(--app-bg)));
  &::before, &::after {
    content: '';
    position: absolute;
  }
  &::before {
    inset: 5px auto auto 4px;
    width: 13px;
    height: 13px;
    border-radius: 2px;
    background: linear-gradient(145deg, var(--end), var(--start));
  }
  &::after {
    inset: 11px 4px auto auto;
    width: 10px;
    height: 1px;
    background: currentColor;
    --line: color-mix(in srgb, currentColor 40%, transparent);
    box-shadow: 0 -4px var(--line), 0 4px var(--line);
  }
  [data-theme-option='vinyl'] &::before {
    border-radius: 50%;
    background: radial-gradient(circle, var(--end) 32%, currentColor 35%);
  }
  [data-theme-option='lyrics'] &::before {
    inset: -5px -4px auto auto;
    width: 19px;
    height: 19px;
    border-radius: 50%;
  }
  [data-theme-option='lyrics'] &::after {
    inset: 11px auto auto 4px;
    width: 14px;
  }
`;

function navigateMenu(event: KeyboardEvent<HTMLDivElement>) {
  const items = Array.from(event.currentTarget.querySelectorAll('button'));
  const current = items.indexOf(event.target as HTMLButtonElement);
  const last = items.length - 1;
  let next: number;
  switch (event.key) {
    case 'ArrowDown': next = current === last ? 0 : current + 1; break;
    case 'ArrowUp': next = current <= 0 ? last : current - 1; break;
    case 'Home': next = 0; break;
    case 'End': next = last; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  items[next]?.focus();
}

interface AudioThemePickerProps {
  theme: AudioPlayerTheme;
  onChange: (theme: AudioPlayerTheme) => void;
}

export function AudioThemePicker({ theme, onChange }: AudioThemePickerProps) {
  const { t } = useI18n();
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const { focused } = useWorkspaceViewerInput();
  const [motion, setMotion] = useAudioThemeMotion();
  const label = t('viewer.audio.theme');

  useLayoutEffect(() => {
    if (!focused && panel.current?.matches(':popover-open')) panel.current.hidePopover();
  }, [focused]);

  return (
    <>
      <Trigger className="audio-theme-trigger" type="button" title={label} aria-label={label}
        aria-haspopup="menu" aria-controls={id} {...{ popovertarget: id }}>
        <OutlineIcon variant="rounded" name="shirt" />
      </Trigger>
      <ThemeMenu ref={panel} id={id} {...{ popover: 'auto' }} className="audio-theme-menu"
        role="menu" aria-label={label} onKeyDown={navigateMenu}>
        {audioPlayerThemes.map(option => (
          <button type="button" key={option} className="menu-item" role="menuitemradio"
            data-theme-option={option} aria-checked={theme === option} tabIndex={-1}
            ref={button => { if (button) button.autofocus = theme === option; }}
            onClick={() => {
              onChange(option);
              panel.current?.hidePopover();
            }}>
            <Preview aria-hidden />
            <span className="menu-item-label">{t(`viewer.audio.theme.${option}`)}</span>
            {theme === option && <OutlineIcon variant="rounded" name="confirm" selected />}
          </button>
        ))}
        <div role="separator" />
        <button type="button" className="menu-item" role="menuitemcheckbox" tabIndex={-1}
          data-theme-motion aria-checked={motion} onClick={() => setMotion(!motion)}>
          <span className="menu-item-label">{t('viewer.audio.theme.motion')}</span>
          <span className="motion-toggle" aria-hidden />
        </button>
      </ThemeMenu>
    </>
  );
}
