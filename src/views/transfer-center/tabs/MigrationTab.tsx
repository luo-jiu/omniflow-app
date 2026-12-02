import { formatMigrationBytes } from '@/modules/transfer-center/format-migration-bytes';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Empty, Progress, Tag, Toast, Typography } from '@douyinfe/semi-ui';
import {
  cancelMigrationTask,
  listMigrationTasks,
  type MigrationTask,
} from '@/modules/transfer-center/services/migration.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { getTranslator, type MessageKey, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';

const { Text } = Typography;

const POLL_INTERVAL_MS = 5000;

const statusPresentation = new Map<string, { color: 'amber' | 'blue' | 'green' | 'red' | 'grey'; label: MessageKey }>([
  ['pending', { color: 'amber', label: 'transfer.pending' }],
  ['running', { color: 'blue', label: 'transfer.running' }],
  ['completed', { color: 'green', label: 'transfer.completed' }],
  ['failed', { color: 'red', label: 'transfer.failed' }],
  ['canceled', { color: 'grey', label: 'transfer.canceled' }],
]);

function statusTag(status: string, t: Translate) {
  const entry = statusPresentation.get(status);
  return <Tag color={entry?.color ?? 'grey'} size="small">{entry ? t(entry.label) : status}</Tag>;
}

const MigrationTab: React.FC = () => {
  const { locale, t } = useI18n();
  const [tasks, setTasks] = useState<MigrationTask[]>([]);
  const [loaded, setLoaded] = useState(false);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const list = await listMigrationTasks({});
      if (!mountedRef.current) return;
      setTasks(list);
      setLoaded(true);
    } catch (err) {
      runtimeLogger.warn('list migration tasks failed', err);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    const id = window.setInterval(refresh, POLL_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      window.clearInterval(id);
    };
  }, [refresh]);

  const handleCancel = async (taskId: string) => {
    try {
      await cancelMigrationTask(taskId);
      Toast.success(getTranslator(getCurrentAppLanguage())('transfer.canceled'));
      refresh();
    } catch (err) {
      runtimeLogger.error('cancel migration failed', err);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(err, t, t('transfer.cancelFailed')));
    }
  };

  if (!loaded) {
    return null;
  }

  if (tasks.length === 0) {
    return (
      <div style={{ padding: '32px 16px' }}>
        <Empty
          description={
            <div style={{ color: 'var(--semi-color-text-2)', fontSize: 12, lineHeight: 1.6 }}>
              {t('transfer.migrationEmpty')}<br />
              {t('transfer.migrationInstructions')}
            </div>
          }
        />
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 4px' }}>
      {tasks.map((task) => {
        const total = Math.max(1, task.totalObjects);
        const percent = Math.min(100, Math.round((task.completedObjects / total) * 100));
        const cancellable = task.status === 'pending' || task.status === 'running';
        return (
          <div
            key={task.id}
            style={{
              border: '1px solid var(--semi-color-border)',
              borderRadius: 8,
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Text strong style={{ flex: 1 }}>
                {t('transfer.migrationTarget', { libraryId: task.libraryId, nodeId: task.rootNodeId, provider: task.targetProvider })}
              </Text>
              {statusTag(task.status, t)}
              {cancellable && (
                <Button size="small" theme="borderless" onClick={() => handleCancel(task.id)}>
                  {t('transfer.cancel')}
                </Button>
              )}
            </div>
            <Progress percent={percent} stroke="var(--semi-color-primary)" size="small" />
            <Text size="small" type="tertiary">
              {[
                t('transfer.objectCount', { completed: task.completedObjects, total: task.totalObjects }),
                task.failedObjects > 0 ? t('transfer.failedCount', { count: task.failedObjects }) : '',
                task.skippedObjects > 0 ? t('transfer.skippedCount', { count: task.skippedObjects }) : '',
                t('transfer.bytesCount', { transferred: formatMigrationBytes(task.transferredBytes, locale), total: formatMigrationBytes(task.totalBytes, locale) }),
              ].filter(Boolean).join(' · ')}
            </Text>
            {task.currentObjectKey && (
              <Text size="small" type="quaternary" ellipsis={{ showTooltip: true }}>
                {t('transfer.currentObject', { key: task.currentObjectKey })}
              </Text>
            )}
            {task.errorMessage && (
              <Text size="small" type="danger">
                {t('transfer.errorDetail', { error: task.errorMessage })}
              </Text>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default MigrationTab;
