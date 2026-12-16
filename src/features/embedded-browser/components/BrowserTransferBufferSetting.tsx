import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { AdjustmentSlider } from '@/components/ui/adjustment-slider';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { useBrowserTransferBufferStore } from '@/features/tab-memory-saver/preferences';
import {
  TRANSFER_BUFFER_MAX_MIB, TRANSFER_BUFFER_MIN_MIB, TRANSFER_BUFFER_STEP_MIB,
} from '@/shared/browser-transfer-buffer';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '../browser-window-feedback';

export function BrowserTransferBufferSetting() {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const { readLimitMiB, subscribe, setLimitMiB } = useBrowserTransferBufferStore();
  const limitMiB = useSyncExternalStore(subscribe, readLimitMiB, readLimitMiB);
  const [recommended, setRecommended] = useState<number | null>(null);
  const label = useId();
  const description = useId();
  const amount = useId();

  useEffect(() => {
    const bridge = window.electronEmbeddedBrowser;
    if (!bridge?.getRecommendedTransferBufferMiB) return;
    void bridge.getRecommendedTransferBufferMiB().then(setRecommended).catch(() => {
      // Selecting automatic still delegates to the host if its recommendation is unavailable.
    });
  }, []);

  function save(value: number | null) {
    if (value !== limitMiB && !setLimitMiB(value)) toast.error(t('browser-settings.performance.bufferSaveFailed'));
  }

  const automatic = limitMiB === null;
  const value = limitMiB ?? recommended;
  const display = value === null ? null : t('browser-settings.performance.bufferSize', { value });
  return <section className="settings-section">
    <div className="settings-section-heading memory-saver-mode">
      <div>
        <h2 id={label}>{t('browser-settings.performance.buffer')}</h2>
        <p className="settings-help" id={description}>{t('browser-settings.performance.bufferHelp')}</p>
      </div>
      <div className="transfer-buffer-mode">
        <span id={amount} className="settings-label">{display}</span>
        <SegmentedControl role="group" aria-labelledby={label} aria-describedby={`${amount} ${description}`}>
          <TextSegmentButton aria-pressed={automatic} onClick={() => save(null)}>
            {t('browser-settings.performance.bufferAuto')}
          </TextSegmentButton>
          <TextSegmentButton aria-pressed={!automatic} onClick={() => save(limitMiB ?? recommended ?? TRANSFER_BUFFER_MIN_MIB)}>
            {t('browser-settings.performance.bufferCustom')}
          </TextSegmentButton>
        </SegmentedControl>
      </div>
    </div>
    {!automatic && <div className="settings-body transfer-buffer-range">
      <AdjustmentSlider aria-labelledby={label} aria-describedby={description} aria-valuetext={display ?? undefined}
        min={TRANSFER_BUFFER_MIN_MIB} max={TRANSFER_BUFFER_MAX_MIB} step={TRANSFER_BUFFER_STEP_MIB}
        value={limitMiB} onChange={event => save(event.currentTarget.valueAsNumber)} />
    </div>}
  </section>;
}
