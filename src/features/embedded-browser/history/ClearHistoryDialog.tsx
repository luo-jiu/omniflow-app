import { useEffect, useId, useRef, useState } from 'react';
import { CompactModal } from '@/components/ui/compact-modal';
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host';
import type { BrowserHistoryBridge } from '@/shared/browser-history';
import type { MessageKey } from '@/shared/i18n';
import { BrowserSettingsLoadError } from '../components/BrowserSettingsLoadError';
import { useBrowserWindowFeedback } from '../browser-window-feedback';
import { useBrowserSettingsI18n } from '../useBrowserSettingsI18n';
import { browserHistory } from './browser-history.api';

type Range = Parameters<BrowserHistoryBridge['previewClear']>[0];
type Preview = Awaited<ReturnType<BrowserHistoryBridge['previewClear']>>;
const ranges: ReadonlyArray<{ range: Range; label: MessageKey }> = [
  { range: 'hour', label: 'browser.history.hour' },
  { range: 'today', label: 'browser.history.today' },
  { range: 'all', label: 'browser.history.all' },
];

export default function ClearHistoryDialog({ owner, onClose }: { owner?: Document; onClose: () => void }) {
  const { t, feedbackText } = useBrowserSettingsI18n();
  const { toast } = useBrowserWindowFeedback();
  const [range, setRange] = useState(ranges[0]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const submitting = useRef(false);
  const name = useId();
  const host = useWorkspaceModalHost(true, () => { if (!submitting.current) onClose(); }, !busy, owner);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    let current = true;
    async function previewRange() {
      try {
        const next = await browserHistory().previewClear(range.range);
        if (current) setPreview(next);
      } catch {
        if (current) setFailed(true);
      }
    }
    void previewRange();
    return () => { current = false; };
  }, [range, attempt]);

  async function clear() {
    if (!preview?.count || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const count = await browserHistory().clear(preview.token);
      if (!mounted.current) return;
      toast.success(feedbackText('browser.history.removed', { count }));
      onClose();
    } catch {
      if (!mounted.current) return;
      toast.error(feedbackText('browser.history.clearFailed'));
      setPreview(null);
      retry(n => n + 1);
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  return <CompactModal {...host} visible centered maskClosable={false} closable={!busy}
    title={t('browser.history.clear')} okText={t('browser-settings.shared.clear')} cancelText={t('common.cancel')}
    onOk={() => { void clear(); }} confirmLoading={busy} okButtonProps={{ type: 'danger', disabled: !preview?.count || busy }}
    cancelButtonProps={{ disabled: busy }}>
    <fieldset style={{ margin: 0, padding: 0, border: 0 }} disabled={busy}>
      <legend>{t('browser.history.range')}</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBlock: 8 }}>
        {ranges.map(item => <label key={item.range}>
          <input type="radio" name={name} value={item.range} checked={item === range} onChange={() => {
            setPreview(null);
            setFailed(false);
            setRange(item);
          }} /> {t(item.label)}
        </label>)}
      </div>
    </fieldset>
    {failed ? <BrowserSettingsLoadError message={t('browser.history.loadFailed')} onRetry={() => {
      setFailed(false);
      retry(n => n + 1);
    }} /> : <p role="status">{preview
      ? t('browser.history.confirm', { range: t(range.label), count: preview.count })
      : t('browser-settings.shared.loading')}</p>}
  </CompactModal>;
}
