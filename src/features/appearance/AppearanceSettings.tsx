import { useI18n } from '@/shared/i18n/react';
import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { inputStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import { SHELLS, workspaceShell } from '@/shells/registry';
import { AppearanceControlContext, AppearanceViewContext } from './appearance.context';
import { defaultSelection } from './appearance-storage';
import { BUILT_IN_COLOR_THEMES, BUILT_IN_ICON_THEMES } from './built-in-themes';
import MinimalFolderPreviews from './MinimalFolderPreviews';
import AppearanceColorField from './AppearanceColorField';
import ImmersiveBackdropSettings from './ImmersiveBackdropSettings';
import FileTabSettings from './FileTabSettings';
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

  .appearance-shell-options {
    flex-wrap: wrap;
    > button { flex: 1 0 64px; padding-inline: 6px; }
  }

  .appearance-description,
  .appearance-status {
    ${textToneStyles('muted')}
    margin: 2px 0 0;
    overflow-wrap: anywhere;
  }

  .appearance-color-control {
    position: relative;
    min-width: 0;
    ${inputStyles}
    width: 100%;
    min-height: 30px;
    border-radius: var(--app-radius-medium);
    cursor: pointer;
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
        <label id={id + '-label'} htmlFor={id} onClick={event => {
          if (event.currentTarget.control) return;
          // The custom combobox needs the same label activation as the native color input.
          const field = event.currentTarget.ownerDocument.getElementById(id);
          if (field?.getAttribute('role') === 'combobox') {
            field.focus();
            field.click();
          }
        }}>{title}</label>
        <p className="appearance-description" id={id + '-description'}>{detail}</p>
      </div>
      {children}
    </div>
  );
}

function AppearanceSelect({ id, value, onChange, options }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <CompactSelect
      id={id}
      aria-labelledby={id + '-label'}
      aria-describedby={id + '-description'}
      value={value}
      optionList={options}
      onChange={next => { if (typeof next === 'string') onChange(next); }}
    />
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
  const supportsBackdrop = workspaceShell(view.shellId).windowBackdrop;
  const missingColor = !BUILT_IN_COLOR_THEMES.some(item => item.id === selected.colorThemeId);
  const missingIcons = !BUILT_IN_ICON_THEMES.some(item => item.id === selected.iconThemeId);
  const accentColor = /^#[\da-f]{6}$/i.test(view.colors['accent.default']) ? view.colors['accent.default'] : '#345847';
  const isPreviewing = controls.phase === 'preview';
  const canApply = isPreviewing && activePreview.current !== null;
  const shellControlId = id + '-shell';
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
      <AppearanceRow id={shellControlId} title={t('shell.appearance.style')} detail={t('shell.appearance.styleDescription')}>
        <SegmentedControl className="appearance-shell-options" role="group"
          aria-labelledby={shellControlId + '-label'} aria-describedby={shellControlId + '-description'}>
          {SHELLS.map(shell => {
            const active = view.shellId === shell.id;
            const label = t(shell.nameKey);
            return (
              <TextSegmentButton key={shell.id} id={active ? shellControlId : undefined} aria-label={label} aria-pressed={active}
                onClick={() => { if (!active) preview({ ...selected, shellId: shell.id }); }}>
                {label}
              </TextSegmentButton>
            );
          })}
        </SegmentedControl>
      </AppearanceRow>
      <AppearanceRow id={modeId} title={t('shell.appearance.mode')} detail={t('shell.appearance.modeDescription')}>
        <AppearanceSelect id={modeId} value={selected.mode} onChange={mode => preview({ ...selected, mode: mode as ThemeSelection['mode'] })}
          options={[
            { value: 'system', label: t('shell.appearance.system') },
            { value: 'light', label: t('shell.appearance.light') },
            { value: 'dark', label: t('shell.appearance.dark') },
          ]} />
      </AppearanceRow>
      {(!supportsBackdrop || missingColor) && (
        <AppearanceRow id={paletteId} title={t('shell.appearance.colors')} detail={t('shell.appearance.colorsDescription')}>
          <AppearanceSelect id={paletteId} value={selected.colorThemeId} onChange={colorThemeId => preview({ ...selected, colorThemeId })}
            options={[
              ...(missingColor ? [{ value: selected.colorThemeId, label: t('shell.appearance.unavailableTheme') }] : []),
              ...BUILT_IN_COLOR_THEMES.map(item => ({ value: item.id, label: t(item.nameKey) })),
            ]} />
        </AppearanceRow>
      )}
      {supportsBackdrop && <ImmersiveBackdropSettings selection={selected} mode={view.mode} preview={preview} />}
      <AppearanceRow id={iconsId} title={t('shell.appearance.icons')} detail={t('shell.appearance.iconsDescription')}>
        <AppearanceSelect id={iconsId} value={selected.iconThemeId} onChange={iconThemeId => preview({ ...selected, iconThemeId })}
          options={[
            ...(missingIcons ? [{ value: selected.iconThemeId, label: t('shell.appearance.unavailableIcons') }] : []),
            ...BUILT_IN_ICON_THEMES.map(item => ({ value: item.id, label: t(item.nameKey) })),
          ]} />
      </AppearanceRow>
      <AppearanceRow id={accentId} title={t('shell.appearance.accent')} detail={t('shell.appearance.accentDescription')}>
        <AppearanceColorField id={accentId} descriptionId={accentId + '-description'} value={accentColor} onChange={previewAccent} />
      </AppearanceRow>

      <FileTabSettings selection={selected} preview={preview} />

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
