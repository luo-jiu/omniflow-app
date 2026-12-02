import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Select, Spin, Toast, Typography } from '@douyinfe/semi-ui';
import {
  enqueueMigration,
  getStorageDistribution,
  type StorageDistributionEntry,
} from '@/modules/transfer-center/services/migration.api';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { formatMigrationBytes } from '@/modules/transfer-center/format-migration-bytes';

interface MigrationDialogProps {
  visible: boolean;
  libraryId: number;
  rootNodeId: number;
  nodeName: string;
  availableProviders: string[];
  onCancel: () => void;
  onSuccess: (taskId: string | null) => void;
}

const { Text } = Typography;

const MigrationDialog: React.FC<MigrationDialogProps> = ({
  visible,
  libraryId,
  rootNodeId,
  nodeName,
  availableProviders,
  onCancel,
  onSuccess,
}) => {
  const { locale, t } = useI18n();
  const [loading, setLoading] = useState(false);
  const [distribution, setDistribution] = useState<StorageDistributionEntry[]>([]);
  const [target, setTarget] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!visible) {
      setDistribution([]);
      setTarget('');
      return;
    }
    let canceled = false;
    setLoading(true);
    getStorageDistribution(libraryId, rootNodeId)
      .then((entries) => {
        if (canceled) return;
        setDistribution(entries);
      })
      .catch((err) => {
        if (canceled) return;
        runtimeLogger.error('storage distribution failed', err);
        const t = getTranslator(getCurrentAppLanguage());
        Toast.error(localizeApiError(err, t, t('transfer.migrationLoadingFailed')));
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [visible, libraryId, rootNodeId]);

  const totalFiles = useMemo(
    () => distribution.reduce((sum, e) => sum + e.fileCount, 0),
    [distribution],
  );
  const totalBytes = useMemo(
    () => distribution.reduce((sum, e) => sum + e.totalBytes, 0),
    [distribution],
  );

  // 100% 已经在某个 provider 上 → 该项禁用
  const fullProvider = useMemo(() => {
    if (distribution.length !== 1) return null;
    const only = distribution[0];
    return only.fileCount === totalFiles ? only.provider : null;
  }, [distribution, totalFiles]);

  const handleConfirm = async () => {
    if (!target) {
      Toast.warning(t('transfer.migrationSelectTarget'));
      return;
    }
    if (target === fullProvider) {
      Toast.warning(t('transfer.migrationAlreadyThere'));
      return;
    }
    setSubmitting(true);
    try {
      const result = await enqueueMigration({
        libraryId,
        rootNodeId,
        targetProvider: target,
      });
      Toast.success(getTranslator(getCurrentAppLanguage())('transfer.migrationQueued', { count: result.plannedObjects }));
      onSuccess(result.task?.id ?? null);
    } catch (err) {
      runtimeLogger.error('enqueue migration failed', err);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(err, t, t('transfer.migrationQueueFailed')));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={t('transfer.migrationDialog')}
      visible={visible}
      onCancel={onCancel}
      onOk={handleConfirm}
      okText={submitting ? t('transfer.migrationSubmitting') : t('transfer.migrationStart')}
      cancelText={t('transfer.cancel')}
      confirmLoading={submitting}
      maskClosable={!submitting}
      width={460}
    >
      {loading ? (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Text strong>{nodeName}</Text>
          <Text type="secondary" size="small">
            {t('transfer.migrationTotal', { count: totalFiles, bytes: formatMigrationBytes(totalBytes, locale) })}
          </Text>

          <div>
            <Text size="small" type="tertiary">
              {t('transfer.migrationDistribution')}
            </Text>
            <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {distribution.length === 0 && (
                <Text size="small" type="quaternary">
                  {t('transfer.migrationNoObjects')}
                </Text>
              )}
              {distribution.map((e) => (
                <Text key={e.provider} size="small">
                  {t('transfer.migrationProvider', { provider: e.provider, count: e.fileCount, bytes: formatMigrationBytes(e.totalBytes, locale) })}
                </Text>
              ))}
            </div>
          </div>

          <div>
            <Text size="small" type="tertiary" style={{ marginBottom: 4, display: 'block' }}>
              {t('transfer.migrationDestination')}
            </Text>
            <Select
              value={target}
              onChange={(v) => setTarget(String(v ?? ''))}
              placeholder={t('transfer.migrationPickProvider')}
              style={{ width: '100%' }}
              optionList={availableProviders.map((p) => ({
                label: p === fullProvider ? t('transfer.migrationAlreadyStored', { provider: p }) : p,
                value: p,
                disabled: p === fullProvider,
              }))}
            />
          </div>
        </div>
      )}
    </Modal>
  );
};

export default MigrationDialog;
