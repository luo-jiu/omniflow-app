import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { useI18n } from '@/shared/i18n/react';
import { formatSize } from '@/utils/formatSize';
import { BrowserSettingsForm } from '../../components/browser-settings-form.styles';
import { clearCaptureTempFiles, inspectCaptureTempFiles, openLegacyCaptureTempFolder, openLegacyCaptureWorkFolder } from '../services/embedded-browser-resource.api';

type Inventory = Awaited<ReturnType<typeof inspectCaptureTempFiles>>;
type Cleanup = Awaited<ReturnType<typeof clearCaptureTempFiles>>;
const legacySections = [
  { action: 'openImport', count: 'legacyCount', bytes: 'legacyBytes', title: 'browser-settings.tempFiles.shared', help: 'browser-settings.tempFiles.sharedHelp', button: 'browser-settings.tempFiles.openFolder' },
  { action: 'openWork', count: 'legacyWorkCount', bytes: 'legacyWorkBytes', title: 'browser-settings.tempFiles.legacyWork', help: 'browser-settings.tempFiles.legacyHelp', button: 'browser-settings.tempFiles.revealFolder' },
] as const;
type Action = 'scan' | 'clear' | typeof legacySections[number]['action'];

export default function CaptureTempFileSettings({ onBack }: { onBack: () => void }) {
  const { t, locale } = useI18n();
  const [inventory, setInventory] = React.useState<Inventory | null>(null);
  const [cleanup, setCleanup] = React.useState<Cleanup | null>(null);
  const [failedAction, setFailedAction] = React.useState<Action | null>(null);
  const [pending, setPending] = React.useState<Action | null>('scan');
  const request = React.useRef<symbol | null>(null);

  const run = React.useCallback(async (action: Action) => {
    if (request.current) return;
    const id = Symbol();
    request.current = id;
    setPending(action);
    setFailedAction(null);
    setCleanup(null);
    let step = action;
    try {
      if (action === 'openImport' || action === 'openWork') {
        const opened = await (action === 'openImport' ? openLegacyCaptureTempFolder() : openLegacyCaptureWorkFolder());
        if (!opened && request.current === id) setFailedAction(action);
        return;
      }
      if (action === 'clear') {
        const result = await clearCaptureTempFiles();
        if (request.current !== id) return;
        setCleanup(result);
        step = 'scan';
      }
      const next = await inspectCaptureTempFiles();
      if (request.current === id) setInventory(next);
    } catch {
      if (request.current === id) {
        setFailedAction(step);
        if (step === 'scan' || step === 'clear') setInventory(null);
      }
    } finally {
      if (request.current === id) {
        request.current = null;
        setPending(null);
      }
    }
  }, []);

  React.useEffect(() => {
    void run('scan');
    return () => { request.current = null; };
  }, [run]);

  return <BrowserSettingsForm>
    <header className="settings-toolbar">
      <div className="settings-title-group">
        <button type="button" aria-label={t('browser-settings.shared.back')} onClick={onBack}><OutlineIcon name="back" inheritColor /></button>
        <h1>{t('browser-settings.tempFiles.title')}</h1>
      </div>
      <ThemeButton onClick={() => void run('scan')} disabled={Boolean(pending)}>{t('browser-settings.tempFiles.refresh')}</ThemeButton>
    </header>
    <section className="settings-section">
      <div className="settings-section-heading">
        <div>
          <h2>{t('browser-settings.tempFiles.unused')}</h2>
          <p className="settings-help">{t('browser-settings.tempFiles.scope')}</p>
        </div>
        <ThemeButton disabled={Boolean(pending) || !inventory?.count} onClick={() => void run('clear')}>{t('browser-settings.tempFiles.clear')}</ThemeButton>
      </div>
      <div className="settings-body" role="status">
        {pending === 'scan' ? t('browser-settings.tempFiles.scanning') : pending === 'clear' ? t('browser-settings.tempFiles.clearing') : inventory &&
          (inventory.count || inventory.sizesIncomplete
            ? t('browser-settings.tempFiles.usage', { count: inventory.count, size: formatSize(inventory.bytes, locale) })
            : t('browser-settings.tempFiles.empty'))}
      </div>
      {inventory?.sizesIncomplete && <p className="settings-help" role="status">{t('browser-settings.tempFiles.incomplete')}</p>}
      {cleanup && <p className="settings-help" role="status">
        {t('browser-settings.tempFiles.cleared', { count: cleanup.removedCount, size: formatSize(cleanup.removedBytes, locale) })}
      </p>}
      {cleanup && cleanup.failedCount > 0 && <p role="alert">{t('browser-settings.tempFiles.partial', { count: cleanup.failedCount })}</p>}
      {(failedAction === 'scan' || failedAction === 'clear') && <p role="alert">
        {t(failedAction === 'scan' ? 'browser-settings.tempFiles.scanFailed' : 'browser-settings.tempFiles.clearFailed')}
      </p>}
    </section>
    {inventory && legacySections.filter(item => inventory[item.count] > 0).map(item => <section className="settings-section" key={item.action}>
      <div className="settings-section-heading">
        <div>
          <h2>{t(item.title)}</h2>
          <p className="settings-help">{t(item.help)}</p>
        </div>
        <ThemeButton disabled={Boolean(pending)} onClick={() => void run(item.action)}>{t(item.button)}</ThemeButton>
      </div>
      <p className="settings-body">{t('browser-settings.tempFiles.usage', { count: inventory[item.count], size: formatSize(inventory[item.bytes], locale) })}</p>
      {failedAction === item.action && <p role="alert">{t('browser-settings.tempFiles.openFailed')}</p>}
    </section>)}
  </BrowserSettingsForm>;
}
