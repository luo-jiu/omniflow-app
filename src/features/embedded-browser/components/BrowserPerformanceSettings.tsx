import { useId, useState, type FormEvent } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton, ThemeInput } from '@/components/ui/theme-foundation';
import { MemorySaverSelect } from '@/features/tab-memory-saver/MemorySaverSelect';
import { HLS_SAVE_MODES, isHlsSaveMode } from '@/shared/browser-transfer-buffer';
import { CompactSelect } from '@/components/ui/compact-select';
import { getAppPopupContainer } from '@/utils/popup-container';
import { useBrowserMemorySaver, useHlsSaveMode } from '@/features/tab-memory-saver/preferences';
import { useI18n } from '@/shared/i18n/react';
import { isKeptActiveHost, MAX_ACTIVE_SITES, resolveSiteHost } from '@/shared/tab-memory-saver';
import { useBrowserWindowFeedback } from '../browser-window-feedback';
import { BrowserSettingsForm } from './browser-settings-form.styles';
import { BrowserTransferBufferSetting } from './BrowserTransferBufferSetting';

export default function BrowserPerformanceSettings({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const { settings, update } = useBrowserMemorySaver();
  const label = useId();
  const hlsLabel = useId();
  const { mode, setMode } = useHlsSaveMode();
  const [input, setInput] = useState('');
  const [error, setError] = useState<'invalid' | 'duplicate' | 'full' | null>(null);

  function addSite(event: FormEvent) {
    event.preventDefault();
    const site = resolveSiteHost(input);
    if (!site) return setError('invalid');
    if (isKeptActiveHost(site, settings.keepActiveSites)) return setError('duplicate');
    if (settings.keepActiveSites.length >= MAX_ACTIVE_SITES) return setError('full');
    if (!update(current => ({ ...current, keepActiveSites: [...current.keepActiveSites, site] }))) {
      return toast.error(t('shell.memorySaver.saveFailed'));
    }
    setInput('');
    setError(null);
  }

  function removeSite(site: string) {
    if (!update(current => ({ ...current, keepActiveSites: current.keepActiveSites.filter(host => host !== site) }))) {
      return toast.error(t('shell.memorySaver.saveFailed'));
    }
    setError(null);
  }

  return <BrowserSettingsForm>
    <header className="settings-toolbar">
      <div className="settings-title-group">
        <button type="button" aria-label={t('browser-settings.shared.back')} onClick={onBack}><OutlineIcon name="back" inheritColor /></button>
        <h1>{t('browser-settings.performance.title')}</h1>
      </div>
    </header>
    <section className="settings-section">
      <div className="settings-section-heading memory-saver-mode">
        <div>
          <h2 id={label}>{t('browser-settings.performance.mode')}</h2>
          <p className="settings-help">{t('browser-settings.performance.help')}</p>
        </div>
        <MemorySaverSelect labelledBy={label} mode={settings.mode}
          onChange={mode => update(current => ({ ...current, mode }))} onError={message => toast.error(message)} />
      </div>
    </section>
    <section className="settings-section">
      <h2>{t('browser-settings.performance.sites')}</h2>
      <p className="settings-help">{t('browser-settings.performance.sitesHelp')}</p>
      <form className="settings-body memory-saver-site" onSubmit={addSite}>
        <ThemeInput value={input} aria-label={t('browser-settings.performance.input')} placeholder={t('browser-settings.performance.example')}
          autoComplete="off" spellCheck={false} maxLength={2048} aria-invalid={!!error}
          onChange={event => { setInput(event.target.value); setError(null); }} />
        <ThemeButton type="submit" disabled={!input.trim()}>{t('browser-settings.performance.add')}</ThemeButton>
      </form>
      {error && <p role="alert" className="settings-reset-warning">{t(`browser-settings.performance.${error}`)}</p>}
      {settings.keepActiveSites.map(site => {
        const remove = t('browser-settings.performance.remove', { site });
        return <div className="settings-body memory-saver-site" key={site}>
          <span className="settings-label">{site}</span>
          <button className="settings-icon-action" type="button" aria-label={remove} title={remove} onClick={() => removeSite(site)}>
            <OutlineIcon name="close" variant="rounded" inheritColor />
          </button>
        </div>;
      })}
    </section>
    <BrowserTransferBufferSetting />
    <section className="settings-section">
      <div className="settings-section-heading memory-saver-mode">
        <div>
          <h2 id={hlsLabel}>{t('browser-settings.performance.hls')}</h2>
          <p className="settings-help">{t(`browser-settings.performance.hlsHelp.${mode}`)}</p>
        </div>
        <CompactSelect aria-labelledby={hlsLabel} value={mode}
          style={{ width: 160, maxWidth: '100%', flexShrink: 0 }}
          getPopupContainer={getAppPopupContainer} position="bottomRight"
          optionList={HLS_SAVE_MODES.map(value => ({ value, label: t(`browser-settings.performance.hlsMode.${value}`) }))}
          onChange={value => {
            if (isHlsSaveMode(value) && !setMode(value)) toast.error(t('browser-settings.performance.hlsSaveFailed'));
          }} />
      </div>
    </section>
  </BrowserSettingsForm>;
}
