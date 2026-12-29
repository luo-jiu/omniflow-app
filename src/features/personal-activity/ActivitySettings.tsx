import { useEffect, useId, useState } from 'react';
import { Button, Switch, Toast } from '@douyinfe/semi-ui';
import { CompactSelect } from '@/components/ui/compact-select';
import { fetchRepositories, type Library } from '@/features/file-explorer/services/file.api';
import { useI18n } from '@/shared/i18n/react';
import { getAppPopupContainer } from '@/utils/popup-container';
import { confirmActivityClear } from './controls';
import { activityScope, queryActivity } from './services/activity.api';
import { controlActivity } from './services/activity-store';
import { subscribeActivity } from './services/changes';

function RecordingPreference({ libraryId }: { libraryId: number }) {
  const { t } = useI18n();
  const label = useId();
  const description = useId();
  const [enabled, setEnabled] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reload, retry] = useState(0);

  useEffect(() => {
    let disposed = false;
    setFailed(false);
    void queryActivity(libraryId, []).then(settings => {
      if (!disposed) setEnabled(settings.enabled);
    }, () => {
      if (!disposed) setFailed(true);
    });
    const stop = subscribeActivity(libraryId, change => {
      if (change.type === 'control' && !change.workId) retry(n => n + 1);
    });
    return () => { disposed = true; stop(); };
  }, [libraryId, reload]);

  const change = async (next: boolean) => {
    setBusy(true);
    try {
      const result = await controlActivity(libraryId, next ? 'resume' : 'pause');
      setEnabled(result.enabled);
    } catch {
      Toast.error(t('activity.changeFailed'));
    } finally { setBusy(false); }
  };

  return <>
    <div className="setting-item">
      <div>
        <div className="setting-title" id={label}>{t('activity.settings')}</div>
        <div className="setting-desc" id={description}>{t('activity.settingsHelp')}</div>
        {failed && <div role="alert" className="setting-desc">{t('activity.unavailable')}</div>}
      </div>
      {failed ? <Button onClick={() => retry(n => n + 1)}>{t('common.retry')}</Button> :
        <Switch aria-labelledby={label} aria-describedby={description} checked={!!enabled}
          loading={busy || enabled === undefined} disabled={busy || enabled === undefined} onChange={change} />}
    </div>
    <div className="setting-item">
      <div>
        <div className="setting-title">{t('activity.clearAll')}</div>
        <div className="setting-desc">{t('activity.clearHelp')}</div>
      </div>
      <Button type="danger" disabled={busy || failed || enabled === undefined}
        onClick={() => confirmActivityClear(libraryId, undefined, t)}>{t('activity.clear')}</Button>
    </div>
  </>;
}

export default function ActivitySettings({ libraryId }: { libraryId?: number }) {
  const { t } = useI18n();
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [selection, select] = useState<number>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const id = libraryId || selection;
  useEffect(() => {
    if (libraryId) return;
    let disposed = false;
    setFailed(false);
    async function list() {
      const options = new Map<number, Library>();
      let cursor: number | undefined;
      while (!disposed) {
        const page = await fetchRepositories(cursor, 50);
        if (disposed) return;
        const count = options.size;
        page.forEach(library => options.set(library.id, library));
        if (page.length < 50 || count === options.size) break;
        cursor = page.at(-1)?.id;
      }
      if (!disposed) setLibraries([...options.values()]);
    }
    void list().catch(() => { if (!disposed) setFailed(true); });
    return () => { disposed = true; };
  }, [libraryId, attempt]);

  return <>
    {!libraryId && <div className="setting-item">
      <div className="setting-title">{t('activity.library')}</div>
      {failed ? <Button onClick={() => retry(n => n + 1)}>{t('common.retry')}</Button> :
        <CompactSelect aria-label={t('activity.library')} placeholder={t('activity.select')} value={selection}
          style={{ width: 'min(200px, 48%)' }} getPopupContainer={getAppPopupContainer}
          optionList={libraries.map(library => ({ value: library.id, label: library.name }))}
          onChange={value => { if (typeof value === 'number') select(value); }} />}
    </div>}
    {id && activityScope(id) ? <RecordingPreference libraryId={id} key={activityScope(id)} /> : null}
  </>;
}
