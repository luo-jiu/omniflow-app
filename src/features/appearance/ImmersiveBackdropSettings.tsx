import { useId, type CSSProperties } from 'react';
import styled from 'styled-components';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import type { ResolvedThemeMode } from '@/contexts/theme.context';
import { useI18n } from '@/shared/i18n/react';
import {
  BACKDROP_KINDS, backdropVariables, normalizeBackdrop, resolveBackdrop, type BackdropPreference,
} from '@/shells/immersive/backdrop';
import AppearanceColorField from './AppearanceColorField';
import { BUILT_IN_COLOR_THEMES } from './built-in-themes';
import { DEFAULT_COLOR_TOKENS, type ColorTokens } from './color-theme';
import type { ThemeSelection } from './theme-state';

const Settings = styled.div`
  padding-block: 11px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 20px;
  .backdrop-heading, .backdrop-themes, .backdrop-custom, .backdrop-field {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .backdrop-heading { justify-content: space-between; }
  .backdrop-title { font-size: 14px; font-weight: 600; }
  .backdrop-current { color: var(--app-text-secondary); }
  .backdrop-themes button {
    gap: 7px;
    min-height: 32px;
    padding-inline: 12px;
    background-color: var(--form-fill, var(--shell-panel));
    &::before {
      content: '';
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background-color: var(--palette-dot);
    }
    &[aria-pressed='true'] {
      background-color: var(--form-hover, var(--shell-glint));
      box-shadow: inset 0 0 0 1.5px var(--palette-dot);
      font-weight: 600;
    }
  }
  .backdrop-options {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: clamp(12px, 2.5cqi, 22px);
    margin-top: 14px;
    padding-inline: 4px;
  }
  .backdrop-options button {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
    gap: 8px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--app-text);
    font: inherit;
    overflow-wrap: anywhere;
    cursor: pointer;
    border-radius: var(--app-radius-medium);
    ${focusVisibleStyles}
    &:focus-visible { outline-offset: 5px; }
  }
  .immersive-backdrop-sample {
    position: relative;
    display: grid;
    place-items: center;
    width: 100%;
    aspect-ratio: 1.75;
    background: var(--shell-backdrop);
    border-radius: var(--app-radius-medium);
    box-shadow: inset 0 0 0 1px var(--app-border-strong);
  }
  button:hover .immersive-backdrop-sample {
    box-shadow: inset 0 0 0 1.5px var(--app-text-muted);
  }
  button[aria-pressed='true'] .immersive-backdrop-sample {
    box-shadow: 0 0 0 2px var(--shell-base), 0 0 0 4px var(--app-accent);
  }
  .backdrop-check {
    position: absolute;
    bottom: 5px;
    right: 5px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--app-accent-foreground);
    background: var(--app-accent);
  }
  .backdrop-custom { gap: 12px 24px; }
  .backdrop-field { flex: 1 1 165px; flex-wrap: nowrap; }
  .backdrop-field label { flex: none; }
  .backdrop-field .appearance-color-control { flex: 1; }
  .backdrop-field:last-child { flex: 1.4 1 190px; }
  .backdrop-field output { flex: none; min-width: 5ch; text-align: right; font-variant-numeric: tabular-nums; }
  @container appearance-settings (max-width: 480px) {
    .backdrop-options { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .backdrop-themes { flex: 1 0 100%; }
    .backdrop-themes button { flex: auto; padding-inline: 5px; }
  }
  @container appearance-settings (max-width: 240px) {
    .backdrop-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .backdrop-field { flex-wrap: wrap; }
    .backdrop-field label { width: 100%; }
    .backdrop-field:last-child { display: grid; grid-template-columns: minmax(0, 1fr) auto; }
    .backdrop-field:last-child label { grid-column: 1 / -1; }
  }
`;

export default function ImmersiveBackdropSettings({ selection, mode, preview }: {
  selection: ThemeSelection;
  mode: ResolvedThemeMode;
  preview: (next: ThemeSelection) => void;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const current = selection.immersiveBackdrop ?? normalizeBackdrop(undefined);
  const theme = BUILT_IN_COLOR_THEMES.find(item => item.id === selection.colorThemeId);
  const update = (patch: Partial<BackdropPreference>) => preview({ ...selection, immersiveBackdrop: { ...current, ...patch } });
  const percent = new Intl.NumberFormat(locale, { style: 'percent' }).format(current.intensity / 100);
  return (
    <Settings>
      {theme && (
        <div className="backdrop-heading">
          <span id={id + '-theme'} className="backdrop-title">{t('shell.appearance.colors')}</span>
          <div className="backdrop-themes" role="group" aria-labelledby={id + '-theme'}>
            {BUILT_IN_COLOR_THEMES.map(item => {
              const colors: Partial<ColorTokens> = item.variants[mode];
              const dot = colors['accent.default'] ?? DEFAULT_COLOR_TOKENS[mode]['accent.default'];
              return (
                <ThemeButton key={item.id} style={{ '--palette-dot': dot } as CSSProperties}
                  aria-pressed={item.id === theme.id}
                  onClick={() => { if (theme.id !== item.id) preview({ ...selection, colorThemeId: item.id }); }}>
                  {t(item.nameKey)}
                </ThemeButton>
              );
            })}
          </div>
        </div>
      )}
      <div>
        <div className="backdrop-heading">
          <span id={id + '-heading'} className="backdrop-title">{t('shell.appearance.backdrop')}</span>
          <span className="backdrop-current" aria-live="polite">
            {current.kind === 'auto'
              ? theme && t('shell.appearance.backdrop.linked', { theme: t(theme.nameKey) })
              : t('shell.appearance.backdrop.pinned', { name: t(`shell.appearance.backdrop.${current.kind}`) })}
          </span>
        </div>
        <div className="backdrop-options" role="group" aria-labelledby={id + '-heading'}>
          {BACKDROP_KINDS.map(kind => {
            const active = current.kind === kind;
            const colors = resolveBackdrop({ ...current, kind }, selection.colorThemeId, mode);
            return (
              <button type="button" key={kind} aria-pressed={active}
                onClick={() => { if (!active) update({ kind }); }}>
                <span className="immersive-backdrop-sample" aria-hidden="true" style={backdropVariables(colors) as CSSProperties}>
                  {kind === 'auto' && <OutlineIcon variant="rounded" name="link" inheritColor />}
                  {kind === 'custom' && <OutlineIcon name="tools" inheritColor />}
                  {active && <span className="backdrop-check"><OutlineIcon name="check" inheritColor /></span>}
                </span>
                {t(`shell.appearance.backdrop.${kind}`)}
              </button>
            );
          })}
        </div>
      </div>
      {current.kind === 'custom' && (
        <div className="backdrop-custom">
          {(['primary', 'secondary'] as const).map(key => (
            <div className="backdrop-field" key={key}>
              <label htmlFor={id + key}>{t(`shell.appearance.backdrop.${key}`)}</label>
              <AppearanceColorField id={id + key} value={current[key]} onChange={color => update({ [key]: color })} />
            </div>
          ))}
          <div className="backdrop-field">
            <label htmlFor={id + '-intensity'}>{t('shell.appearance.backdrop.intensity')}</label>
            <AdjustmentSlider id={id + '-intensity'} min={0} max={100} step={1} value={current.intensity}
              aria-valuetext={percent} onChange={event => update({ intensity: event.currentTarget.valueAsNumber })} />
            <output htmlFor={id + '-intensity'}>{percent}</output>
          </div>
        </div>
      )}
    </Settings>
  );
}
