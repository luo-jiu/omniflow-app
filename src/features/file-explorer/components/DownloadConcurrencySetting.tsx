import { useId } from 'react';
import { CompactSelect } from '@/components/ui/compact-select';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { getAppPopupContainer } from '@/utils/popup-container';
import { DOWNLOAD_CONCURRENCY_OPTIONS, setDownloadConcurrency, useDownloadConcurrency } from '../hooks/useDownloadConcurrency';

export default function DownloadConcurrencySetting() {
  const { locale, t } = useI18n();
  const concurrency = useDownloadConcurrency();
  const titleId = useId();
  const formatter = getNumberFormatter(locale);

  return (
    <div className="setting-item">
      <div>
        <div className="setting-title" id={titleId}>{t('files.settings.downloadConcurrency')}</div>
        <div className="setting-desc">{t('files.settings.downloadConcurrencyHelp')}</div>
      </div>
      <CompactSelect
        aria-labelledby={titleId}
        value={concurrency}
        style={{ width: 'min(188px, 45%)', flexShrink: 0 }}
        getPopupContainer={getAppPopupContainer}
        optionList={DOWNLOAD_CONCURRENCY_OPTIONS.map(value => ({ value, label: formatter.format(value) }))}
        onChange={value => {
          if (typeof value === 'number') setDownloadConcurrency(value);
        }}
      />
    </div>
  );
}
