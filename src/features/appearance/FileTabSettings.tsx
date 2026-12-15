import { useId, useState, type CSSProperties } from 'react';
import { Switch } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useI18n } from '@/shared/i18n/react';
import {
  DEFAULT_FILE_TAB_TRANSPARENCY,
  DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND,
  MAX_FILE_TAB_TRANSPARENCY,
  fileTabVariables,
} from './file-tab-preferences';
import FileTabPreview from './FileTabPreview';
import type { ThemeSelection } from './theme-state';

const Settings = styled.div`
  .tab-label, .tab-slider { display: flex; align-items: center; gap: 8px; }
  .tab-label { flex-wrap: wrap; }
  .tab-label button { padding: 2px 5px; }
  .tab-slider output {
    min-width: 4ch;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .tab-switch { justify-self: end; }
  @container appearance-settings (max-width: 330px) {
    .tab-switch { justify-self: start; }
  }
`;

export default function FileTabSettings({ selection, preview }: {
  selection: ThemeSelection;
  preview: (selection: ThemeSelection) => void;
}) {
  const { t, locale } = useI18n();
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  // Keep pointer moves in the sample. Only publish the final value through the
  // shared appearance transaction, and discard a drag if its owner changed.
  const [drag, setDrag] = useState<{ selection: ThemeSelection; value: number } | null>(null);
  const transparency = selection.fileTabTransparency ?? DEFAULT_FILE_TAB_TRANSPARENCY;
  const showBackground = selection.showInactiveFileTabBackground ?? DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND;
  const value = drag?.selection === selection ? drag.value : transparency;
  const percent = new Intl.NumberFormat(locale, { style: 'percent' }).format(value / 100);
  const changed = transparency !== DEFAULT_FILE_TAB_TRANSPARENCY || showBackground !== DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND;
  const update = (next: number) => {
    if (next !== transparency) preview({ ...selection, fileTabTransparency: next });
  };

  return (
    <Settings>
      <div className="appearance-row">
        <div className="tab-label">
          <label htmlFor={id}>{t('shell.appearance.tabTransparency')}</label>
          <ThemeButton
            $variant="quiet"
            aria-expanded={expanded}
            aria-controls={id + '-preview'}
            onClick={() => setExpanded(open => !open)}
          >
            {t('shell.appearance.tabPreview')}
            <OutlineIcon name={expanded ? 'chevron-up' : 'chevron-down'} inheritColor />
          </ThemeButton>
        </div>
        <div className="tab-slider">
          <AdjustmentSlider
            id={id} min={0} max={MAX_FILE_TAB_TRANSPARENCY} step={1} value={value}
            aria-valuetext={percent} aria-controls={id + '-preview'}
            onPointerDown={event => {
              if (event.button !== 0) return;
              setExpanded(true);
              setDrag({ selection, value });
            }}
            onClick={() => setExpanded(true)}
            onChange={event => {
              const next = event.currentTarget.valueAsNumber;
              setExpanded(true);
              if (!drag) update(next);
              else if (drag.selection === selection) setDrag({ selection, value: next });
            }}
            onPointerUp={event => {
              if (drag?.selection === selection) update(event.currentTarget.valueAsNumber);
              setDrag(null);
            }}
            onPointerCancel={() => setDrag(null)}
            onBlur={() => setDrag(null)}
          />
          <output htmlFor={id}>{percent}</output>
        </div>
      </div>
      <div className="appearance-row">
        <div className="tab-label">
          <label htmlFor={id + '-inactive'}>{t('shell.appearance.inactiveTabBackground')}</label>
          <ThemeButton $variant="quiet" disabled={!changed} onClick={() => preview({
            ...selection,
            fileTabTransparency: DEFAULT_FILE_TAB_TRANSPARENCY,
            showInactiveFileTabBackground: DEFAULT_SHOW_INACTIVE_FILE_TAB_BACKGROUND,
          })}>
            {t('shell.appearance.resetTabs')}
          </ThemeButton>
        </div>
        <Switch
          id={id + '-inactive'} size="small" className="tab-switch" checked={showBackground}
          onChange={checked => {
            setExpanded(true);
            preview({ ...selection, showInactiveFileTabBackground: checked });
          }}
        />
      </div>
      <div id={id + '-preview'} hidden={!expanded} style={fileTabVariables({
        fileTabTransparency: value, showInactiveFileTabBackground: showBackground,
      }) as CSSProperties}>
        {expanded && <FileTabPreview />}
      </div>
    </Settings>
  );
}
