import { useI18n } from '@/shared/i18n/react';
import { getNumberFormatter, type Translate } from '@/shared/i18n';
import React from 'react';
import { Button, Toast } from '@douyinfe/semi-ui';
import { IconDownload, IconRestart } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';

import {
  checkForAppUpdate,
  downloadAppUpdate,
  getAppUpdateSnapshot,
  installAppUpdate,
  subscribeAppUpdate,
} from '../services/app-update.api';
import type { AppUpdateSnapshot } from '../types';

const INITIAL_SNAPSHOT: AppUpdateSnapshot = {
  availableVersion: null,
  checkedAt: null,
  currentVersion: '0.0.0',
  message: null,
  progress: null,
  releaseNotes: null,
  status: 'idle',
  supported: false,
};

function resolveStatusText(snapshot: AppUpdateSnapshot, t: Translate): string {

  switch (snapshot.status) {
    case 'checking':
      return t('desktop.update.checking');
    case 'up-to-date':
      return t('desktop.update.latest');
    case 'available':
      return t('desktop.update.newVersion', { version: snapshot.availableVersion ?? '' });
    case 'downloading':
      return t('desktop.update.downloadingVersion', { version: snapshot.availableVersion ?? '' });
    case 'verifying':
      return t('desktop.update.verifyingVersion', { version: snapshot.availableVersion ?? '' });
    case 'downloaded':
      return t('desktop.update.readyVersion', { version: snapshot.availableVersion ?? '' });
    case 'installing':
      return t('desktop.update.installingMessage');
    case 'error':
      return t('desktop.update.failed');
    case 'disabled':
      return t('desktop.update.disabled');
    default:
      return t('desktop.update.idle');
  }
}

const AppUpdateSettings: React.FC = () => {
  const { t, locale } = useI18n();
  const [snapshot, setSnapshot] = React.useState<AppUpdateSnapshot>(INITIAL_SNAPSHOT);

  React.useEffect(() => {
    let active = true;
    void getAppUpdateSnapshot().then((next) => {
      if (active) setSnapshot(next);
    });
    const unsubscribe = subscribeAppUpdate((next) => {
      if (active) setSnapshot(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const runAction = React.useCallback(async () => {
    try {
      if (snapshot.status === 'available') {
        setSnapshot(await downloadAppUpdate());
        return;
      }
      if (snapshot.status === 'downloaded') {
        setSnapshot(await installAppUpdate());
        return;
      }
      setSnapshot(await checkForAppUpdate());
    } catch (error: any) {
      Toast.error((locale === 'zh-CN' && error?.message) || t('desktop.update.actionFailed'));
    }
  }, [locale, snapshot.status, t]);

  const busy = snapshot.status === 'checking'
    || snapshot.status === 'downloading'
    || snapshot.status === 'verifying'
    || snapshot.status === 'installing';
  const progressPercent = Math.max(0, Math.min(100, snapshot.progress?.percent ?? 0));
  const progressLabel = getNumberFormatter(locale, { style: 'percent' }).format(progressPercent / 100);
  const actionLabel = snapshot.status === 'available'
    ? t('desktop.update.download')
    : snapshot.status === 'downloaded'
      ? t('desktop.update.restart')
      : snapshot.status === 'checking'
        ? t('desktop.update.checkingAction')
        : snapshot.status === 'downloading'
          ? progressLabel
          : snapshot.status === 'verifying'
            ? t('desktop.update.verifyingAction')
            : snapshot.status === 'installing'
              ? t('desktop.update.installingAction')
              : t('desktop.update.check');
  const actionIcon = snapshot.status === 'available'
    ? <IconDownload />
    : snapshot.status === 'downloaded'
      ? <IconRestart />
      : <OutlineIcon name="refresh" />;

  return (
    <div className="setting-item app-update-setting">
      <div className="app-update-copy">
        <div className="setting-title">{t('desktop.update.title')}</div>
        <div className={`setting-desc ${snapshot.status === 'error' ? 'is-error' : ''}`}>
          {(locale === 'zh-CN' && snapshot.status === 'error' && snapshot.message) || resolveStatusText(snapshot, t)}
        </div>
        {snapshot.status === 'downloading' ? (
          <div className="app-update-progress" aria-label={t('desktop.update.progress', { percent: progressLabel })}>
            <span style={{ width: `${progressPercent}%` }} />
          </div>
        ) : null}
      </div>
      <div className="app-update-actions">
        <span className="app-version">v{snapshot.currentVersion}</span>
        <Button
          icon={actionIcon}
          theme={snapshot.status === 'downloaded' ? 'solid' : 'borderless'}
          type={snapshot.status === 'downloaded' ? 'primary' : 'tertiary'}
          className="settings-action-btn manage"
          disabled={!snapshot.supported || busy}
          loading={snapshot.status === 'checking'}
          onClick={() => {
            void runAction();
          }}
        >
          {actionLabel}
        </Button>
      </div>
    </div>
  );
};

export default AppUpdateSettings;
