import { useContext, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { Switch } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import type { ResolvedThemeMode } from '@/contexts/theme.context';
import { useI18n } from '@/shared/i18n/react';
import {
  BACKDROP_KINDS, backdropVariables, normalizeBackdrop, panelTransparency, resolveBackdrop, type BackdropPreference,
} from '@/shells/backdrop';
import AppearanceColorField from './AppearanceColorField';
import { BUILT_IN_COLOR_THEMES } from './built-in-themes';
import { DEFAULT_COLOR_TOKENS, type ColorTokens } from './color-theme';
import type { ThemeSelection } from './theme-state';
import { WallpaperContext } from './wallpaper.context';
import { discardWallpaper, importWallpaper, WALLPAPER_ACCEPT } from './wallpaper-image';

const Settings = styled.div`
  padding-block: 11px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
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
    background-color: var(--form-fill, var(--shell-panel, var(--app-fill-subtle)));
    &::before {
      content: '';
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background-color: var(--palette-dot);
    }
    &[aria-pressed='true'] {
      background-color: var(--form-hover, var(--shell-glint, var(--app-fill-strong)));
      box-shadow: inset 0 0 0 1.5px var(--palette-dot);
      font-weight: 600;
    }
  }
  .backdrop-options {
    display: grid;
    grid-template-columns: repeat(${BACKDROP_KINDS.length}, minmax(0, 1fr));
    gap: clamp(12px, 2.1cqi, 18px);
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
    aspect-ratio: 1.58;
    min-height: 42px;
    background: var(--shell-backdrop);
    border-radius: var(--app-radius-medium);
    box-shadow: inset 0 0 0 1px var(--app-border-strong);
  }
  .immersive-backdrop-sample[data-default] { background: var(--shell-base); }
  .immersive-backdrop-sample[data-classic] {
    background: linear-gradient(to right, var(--app-bg-sidebar) 30%, var(--app-workspace-base) 30%);
  }
  .immersive-backdrop-sample[data-image] { background: var(--app-fill-subtle); }
  .immersive-backdrop-sample img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    object-fit: cover;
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
  .backdrop-custom { gap: 10px 20px; }
  .backdrop-field { flex: 1 1 165px; flex-wrap: nowrap; }
  .backdrop-field label { flex: none; }
  .backdrop-field .appearance-color-control { flex: 1; }
  .backdrop-slider { flex: 1.4 1 190px; }
  .backdrop-field output { flex: none; min-width: 5ch; text-align: right; font-variant-numeric: tabular-nums; }
  .backdrop-material .appearance-row { padding: 0; }
  .backdrop-material .appearance-row + .appearance-row { margin-top: 12px; }
  .backdrop-material .backdrop-switch { justify-self: end; }
  @container appearance-settings (max-width: 700px) {
    .backdrop-options { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
  @container appearance-settings (max-width: 390px) {
    .backdrop-options { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
    .backdrop-themes { flex: 1 0 100%; }
    .backdrop-themes button { flex: auto; padding-inline: 5px; }
  }
  @container appearance-settings (max-width: 330px) {
    .backdrop-material .backdrop-switch { justify-self: start; }
  }
  @container appearance-settings (max-width: 250px) {
    .backdrop-options { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .backdrop-field { flex-wrap: wrap; }
    .backdrop-field label { width: 100%; }
    .backdrop-slider { display: grid; grid-template-columns: minmax(0, 1fr) auto; }
    .backdrop-slider label { grid-column: 1 / -1; }
  }
`;

export default function WindowBackdropSettings({ selection, mode, phase, preview }: {
  selection: ThemeSelection;
  mode: ResolvedThemeMode;
  phase: string;
  preview: (next: ThemeSelection) => boolean;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const current = selection.immersiveBackdrop ?? normalizeBackdrop(undefined);
  const classic = selection.shellId === 'omniflow.classic';
  const wallpaper = useContext(WallpaperContext);
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<symbol | null>(null);
  const [status, setStatus] = useState<'loading' | 'failed' | null>(null);
  // Saving can commit the same selection object. Invalidate in-flight work on
  // both transaction changes and edits, including account switches and unmount.
  useLayoutEffect(() => {
    setStatus(null);
    return () => { request.current = null; };
  }, [selection, phase]);
  const theme = BUILT_IN_COLOR_THEMES.find(item => item.id === selection.colorThemeId);
  const backgroundStatus = () => {
    switch (current.kind) {
      case 'auto': return t(classic ? 'shell.appearance.backdrop.classic' : 'shell.appearance.backdrop.neutral');
      case 'theme': return theme ? t('shell.appearance.backdrop.linked', { theme: t(theme.nameKey) }) : t('shell.appearance.backdrop.theme');
      default: return t('shell.appearance.backdrop.pinned', { name: t(`shell.appearance.backdrop.${current.kind}`) });
    }
  };
  const update = (patch: Partial<BackdropPreference>) => preview({ ...selection, immersiveBackdrop: { ...current, ...patch } });
  const chooseImage = async (file: File) => {
    const ticket = Symbol();
    request.current = ticket;
    setStatus('loading');
    try {
      const imageId = await importWallpaper(file);
      if (ticket !== request.current || !update({ kind: 'image', imageId })) {
        void discardWallpaper(imageId).catch(() => undefined);
        if (ticket === request.current) setStatus(null);
      }
    } catch {
      if (ticket === request.current) setStatus('failed');
    }
  };
  const transparency = classic ? 'classicTransparency' : 'immersiveTransparency';
  const slider = (key: 'intensity' | 'blur' | 'imageIntensity' | 'transparency') => {
    const panel = key === 'transparency';
    const value = panel ? panelTransparency(current, selection.shellId, mode) : current[key];
    const text = key === 'blur' ? t('shell.appearance.backdrop.pixels', { value })
      : new Intl.NumberFormat(locale, { style: 'percent' }).format(value / 100);
    return (
      <div className="backdrop-field backdrop-slider">
        {!panel && <label htmlFor={id + key}>{t(`shell.appearance.backdrop.${key}`)}</label>}
        <AdjustmentSlider id={id + key} min={0} max={panel ? 80 : key === 'blur' ? 28 : 100} step={1} value={value}
          aria-valuetext={text} onChange={event => update({ [panel ? transparency : key]: event.currentTarget.valueAsNumber })} />
        <output htmlFor={id + key}>{text}</output>
      </div>
    );
  };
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
          <span className="backdrop-current" aria-live="polite">{backgroundStatus()}</span>
        </div>
        <div className="backdrop-options" role="group" aria-labelledby={id + '-heading'}>
          {BACKDROP_KINDS.map(kind => {
            const active = current.kind === kind;
            const colors = resolveBackdrop({ ...current, kind }, selection.colorThemeId, mode);
            return (
              <button type="button" key={kind} aria-pressed={active}
                onClick={() => {
                  if (kind === 'image' && (!current.imageId || active)) fileInput.current?.click();
                  else if (!active) update({ kind });
                }}>
                <span className="immersive-backdrop-sample" aria-hidden="true" style={backdropVariables(colors) as CSSProperties}
                  data-default={kind === 'auto' || undefined} data-classic={(classic && kind === 'auto') || undefined}
                  data-image={kind === 'image' || undefined}>
                  {kind === 'theme' && <OutlineIcon variant="rounded" name="link" inheritColor />}
                  {kind === 'custom' && <OutlineIcon name="tools" inheritColor />}
                  {kind === 'image' && (wallpaper.url
                    ? <img src={wallpaper.url} alt="" draggable={false} />
                    : <OutlineIcon name="file-image" inheritColor />)}
                  {active && <span className="backdrop-check"><OutlineIcon name="check" inheritColor /></span>}
                </span>
                {t(`shell.appearance.backdrop.${kind}`)}
              </button>
            );
          })}
        </div>
      </div>
      <input type="file" ref={fileInput} hidden accept={WALLPAPER_ACCEPT} aria-label={t('shell.appearance.backdrop.choose')}
        onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void chooseImage(file);
        }} />
      {status === 'loading' && <span role="status">{t('shell.appearance.backdrop.loading')}</span>}
      {status === 'failed' && <span role="alert">{t('shell.appearance.backdrop.failed')}</span>}
      {current.kind === 'image' && (
        <div className="backdrop-custom">
          <ThemeButton onClick={() => fileInput.current?.click()}>
            {t(current.imageId ? 'shell.appearance.backdrop.replace' : 'shell.appearance.backdrop.choose')}
          </ThemeButton>
          <ThemeButton $variant="quiet" onClick={() => update({ kind: 'auto', imageId: '' })}>
            {t('shell.appearance.backdrop.remove')}
          </ThemeButton>
          {!current.imageId || wallpaper.failed ? <span role="alert">{t('shell.appearance.backdrop.unavailable')}</span> : (
            <>{slider('imageIntensity')}{slider('blur')}</>
          )}
        </div>
      )}
      {(current.kind === 'custom' || current.kind === 'solid') && (
        <div className="backdrop-custom">
          {(['primary', 'secondary'] as const).map(key => (key === 'primary' || current.kind === 'custom') && (
            <div className="backdrop-field" key={key}>
              <label htmlFor={id + key}>{t(`shell.appearance.backdrop.${key}`)}</label>
              <AppearanceColorField id={id + key} value={current[key]} onChange={color => update({ [key]: color })} />
            </div>
          ))}
          {slider('intensity')}
        </div>
      )}
      <div className="backdrop-material">
        <div className="appearance-row">
          <div>
            <label htmlFor={id + 'transparency'}>{t('shell.appearance.backdrop.transparency')}</label>
            <p className="appearance-description">{t('shell.appearance.backdrop.transparencyDetail')}</p>
          </div>
          {slider('transparency')}
        </div>
        <div className="appearance-row">
          <label htmlFor={id + '-cover'}>{t('shell.appearance.backdrop.followCover')}</label>
          <Switch id={id + '-cover'} size="small" className="backdrop-switch" checked={current.followCover}
            onChange={checked => update({ followCover: checked })} />
        </div>
      </div>
    </Settings>
  );
}
