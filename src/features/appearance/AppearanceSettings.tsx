import { useI18n } from '@/shared/i18n/react';
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { inputStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import { AppearanceControlContext, AppearanceViewContext } from './appearance.context';
import { defaultSelection } from './appearance-storage';
import { BUILT_IN_COLOR_THEMES, BUILT_IN_ICON_THEMES } from './built-in-themes';
import MinimalFolderPreviews from './MinimalFolderPreviews';
import type { ThemeOperationToken, ThemeSelection } from './theme-state';

const Panel = styled.section`
  container: appearance-settings / inline-size;
  font-size: 12px;
  line-height: 1.5;

  h3 {
    margin: 12px 0 0;
    font-size: 15px;
    font-weight: 600;
  }

  .appearance-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(132px, 176px);
    align-items: center;
    gap: 8px 20px;
    padding: 11px 0;
  }

  .appearance-row label {
    font-size: 14px;
    font-weight: 600;
  }

  .appearance-description,
  .appearance-status {
    ${textToneStyles('muted')}
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }

  .appearance-select,
  .appearance-color-control {
    position: relative;
    min-width: 0;
  }

  .appearance-select select,
  .appearance-color-control {
    ${inputStyles}
    width: 100%;
    min-height: 30px;
    border-radius: var(--app-radius-medium);
    cursor: pointer;
  }

  .appearance-select select {
    appearance: none;
    padding: 4px 28px 4px 10px;
    text-overflow: ellipsis;
  }

  .appearance-select svg {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
    ${textToneStyles('muted')}
  }

  .appearance-color-control {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
    font-variant-numeric: tabular-nums;
  }

  .appearance-color-control:focus-within {
    outline: 2px solid var(--app-focus-border);
    outline-offset: -2px;
  }

  .appearance-swatch {
    width: 16px;
    height: 16px;
    border: 1px solid var(--app-border-strong);
    border-radius: var(--app-radius-small);
    flex: none;
  }

  .appearance-color-control input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }

  .appearance-footer {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 16px;
    margin-top: 12px;
  }

  .appearance-actions {
    display: flex;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 6px;
    margin-left: auto;
  }

  .appearance-footer button { min-height: 30px; }
  .appearance-status, [role='alert'] { margin: 8px 0 0; }
  [role='alert'] { color: var(--app-danger-text); }

  @container appearance-settings (max-width: 330px) {
    .appearance-row { grid-template-columns: minmax(0, 1fr); }
  }
`;

function AppearanceRow({ id, title, detail, children }: { id: string; title: string; detail: string; children: ReactNode }) {
  return (
    <div className="appearance-row">
      <div>
        <label htmlFor={id}>{title}</label>
        <p className="appearance-description" id={id + '-description'}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

function AppearanceSelect({ id, value, onChange, children }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="appearance-select">
      <select
        id={id}
        aria-describedby={id + '-description'}
        value={value}
        onChange={event => onChange(event.currentTarget.value)}
      >
        {children}
      </select>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true" focusable="false">
        <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export default function AppearanceSettings({ onOpenPreview, onModeSaved, showHeading = false }: {
  onOpenPreview?: () => void;
  onModeSaved: (mode: ThemeSelection['mode']) => void;
  showHeading?: boolean;
}) {
  const controls = useContext(AppearanceControlContext);
  const { t } = useI18n();
  const view = useContext(AppearanceViewContext);
  const activePreview = useRef<ThemeOperationToken | null>(null);
  const id = useId();
  const [error, setError] = useState<'shell.appearance.invalid' | 'shell.appearance.saveFailed' | null>(null);
  const cancel = controls?.cancel;
  useEffect(() => () => { if (activePreview.current) cancel?.(activePreview.current); }, [cancel]);
  if (!controls || !view) return null;

  const selected = controls.selection;
  const missingColor = !BUILT_IN_COLOR_THEMES.some(item => item.id === selected.colorThemeId);
  const missingIcons = !BUILT_IN_ICON_THEMES.some(item => item.id === selected.iconThemeId);
  const accentColor = /^#[\da-f]{6}$/i.test(view.colors['accent.default']) ? view.colors['accent.default'] : '#345847';
  const isPreviewing = controls.phase === 'preview';
  const canApply = isPreviewing && activePreview.current !== null;
  const modeId = id + '-mode';
  const paletteId = id + '-palette';
  const iconsId = id + '-icons';
  const accentId = id + '-accent';

  const preview = (selection: ThemeSelection) => {
    try {
      activePreview.current = controls.preview(selection);
      setError(null);
    } catch {
      setError('shell.appearance.invalid');
    }
  };

  const savePreview = () => {
    const token = activePreview.current;
    if (!token) return;
    activePreview.current = null;
    const modeChanged = selected.mode !== controls.committedMode;
    if (controls.confirm(token)) {
      setError(null);
      if (modeChanged) onModeSaved(selected.mode);
    } else {
      setError('shell.appearance.saveFailed');
    }
  };

  const cancelPreview = () => {
    if (activePreview.current) controls.cancel(activePreview.current);
    activePreview.current = null;
    setError(null);
  };

  const previewAccent = (color: string) => preview({
    ...selected,
    overrides: {
      ...selected.overrides,
      colors: {
        ...selected.overrides?.colors,
        'accent.default': color,
        'text.link': color,
        'focus.border': color,
      },
    },
  });

  return (
    <Panel aria-label={t('shell.appearance.panel')}>
      {showHeading && <h3>{t('shell.appearance.heading')}</h3>}
      <AppearanceRow id={modeId} title={t('shell.appearance.mode')} detail={t('shell.appearance.modeDescription')}>
        <AppearanceSelect id={modeId} value={selected.mode} onChange={mode => preview({ ...selected, mode: mode as ThemeSelection['mode'] })}>
          <option value="system">{t('shell.appearance.system')}</option>
          <option value="light">{t('shell.appearance.light')}</option>
          <option value="dark">{t('shell.appearance.dark')}</option>
        </AppearanceSelect>
      </AppearanceRow>
      <AppearanceRow id={paletteId} title={t('shell.appearance.colors')} detail={t('shell.appearance.colorsDescription')}>
        <AppearanceSelect id={paletteId} value={selected.colorThemeId} onChange={colorThemeId => preview({ ...selected, colorThemeId })}>
          {missingColor && <option value={selected.colorThemeId}>{t('shell.appearance.unavailableTheme')}</option>}
          {BUILT_IN_COLOR_THEMES.map(item => <option value={item.id} key={item.id}>{t(item.nameKey)}</option>)}
        </AppearanceSelect>
      </AppearanceRow>
      <AppearanceRow id={iconsId} title={t('shell.appearance.icons')} detail={t('shell.appearance.iconsDescription')}>
        <AppearanceSelect id={iconsId} value={selected.iconThemeId} onChange={iconThemeId => preview({ ...selected, iconThemeId })}>
          {missingIcons && <option value={selected.iconThemeId}>{t('shell.appearance.unavailableIcons')}</option>}
          {BUILT_IN_ICON_THEMES.map(item => <option value={item.id} key={item.id}>{t(item.nameKey)}</option>)}
        </AppearanceSelect>
      </AppearanceRow>
      <AppearanceRow id={accentId} title={t('shell.appearance.accent')} detail={t('shell.appearance.accentDescription')}>
        <div className="appearance-color-control">
          <span className="appearance-swatch" aria-hidden="true" style={{ backgroundColor: accentColor }} />
          <span aria-hidden="true">{accentColor.toUpperCase()}</span>
          <input
            id={accentId}
            type="color"
            aria-describedby={accentId + '-description'}
            value={accentColor}
            onChange={event => previewAccent(event.currentTarget.value)}
          />
        </div>
      </AppearanceRow>

      {(missingColor || missingIcons) && (
        <p className="appearance-status" role="status">{t('shell.appearance.fallback')}</p>
      )}
      <footer className="appearance-footer">
        {onOpenPreview && (
          <ThemeButton
            $variant="outline"
            onClick={onOpenPreview}
            aria-describedby={id + '-status'}
            disabled={isPreviewing}
          >
            {t('shell.appearance.preview')}
          </ThemeButton>
        )}
        <div className="appearance-actions">
          <ThemeButton $variant="quiet" onClick={() => preview(defaultSelection('system'))}>{t('shell.appearance.restore')}</ThemeButton>
          <ThemeButton onClick={cancelPreview} disabled={!canApply}>{t('shell.appearance.cancel')}</ThemeButton>
          <ThemeButton $variant="primary" onClick={savePreview} disabled={!canApply}>{t('shell.appearance.save')}</ThemeButton>
        </div>
      </footer>
      <p id={id + '-status'} className="appearance-status" role="status">
        {isPreviewing ? t('shell.appearance.previewing') : t('shell.appearance.idle')}
      </p>
      {error && <p role="alert">{t(error)}</p>}
      <MinimalFolderPreviews colorThemeId={selected.colorThemeId} />
    </Panel>
  );
}
