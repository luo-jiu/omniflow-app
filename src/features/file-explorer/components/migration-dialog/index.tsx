import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Spin, Toast, Typography } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';
import { StorageProviderSelect } from '@/features/file-explorer/components/directory-tree/modals/StorageProviderSelect';
import { useStorageProviderDirectory } from '@/features/storage-config/use-storage-provider-directory';
import { StorageDistribution } from '@/features/file-explorer/components/storage-distribution/StorageDistribution';
import { enqueueMigration, enqueueMigrationBatch } from '@/modules/transfer-center/services/migration.api';
import { formatMigrationBytes } from '@/modules/transfer-center/format-migration-bytes';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { useLiveI18n } from '@/shared/i18n/react';
import { ApiResponseError } from '@/service/request/api-error';
import { localizeApiError } from '@/service/request/localize-api-error';
import { loadMigrationSelectionUsage, type MigrationDialogNode, type MigrationSelectionUsage } from './selection-usage';

export type { MigrationDialogNode } from './selection-usage';

interface MigrationDialogProps {
  libraryId: number;
  nodes: readonly MigrationDialogNode[];
  onCancel: () => void;
  onSuccess: () => void;
}

const { Text } = Typography;

export default function MigrationDialog({
  libraryId, nodes, onCancel, onSuccess,
}: MigrationDialogProps) {
  const { locale, t, translate } = useLiveI18n();
  const targetLabelId = useId();
  const targetErrorId = useId();
  const directory = useStorageProviderDirectory(true);
  const targetError = directory.state === 'failed' ? t('files.create.loadBucketsFailed')
    : directory.state === 'ready' && !directory.providers.length ? t('files.create.noBuckets') : '';
  const [usage, setUsage] = useState<MigrationSelectionUsage>();
  const [target, setTarget] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const busy = useRef(false);
  const session = useRef<AbortController | null>(null);
  const singleNode = nodes.length === 1 ? nodes[0] : undefined;

  useEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    setUsage(undefined);
    void loadMigrationSelectionUsage(libraryId, nodes, controller.signal).then(result => {
      if (!controller.signal.aborted) setUsage(result);
    });
    return () => controller.abort();
  }, [libraryId, nodes]);

  const objectsByNode = usage?.objectsByNode;
  const sourceProviders = useMemo(() => {
    const providers = new Set<string>();
    for (const rows of objectsByNode?.values() ?? []) {
      for (const row of rows) if (row.fileCount > 0) providers.add(row.provider);
    }
    return providers;
  }, [objectsByNode]);
  const canSubmit = sourceProviders.size > 0 && !(sourceProviders.size === 1 && sourceProviders.has(target))
    && directory.providers.some(provider => provider.alias === target);
  const singleObjects = singleNode && objectsByNode?.get(singleNode.id);

  const handleConfirm = async () => {
    const signal = session.current?.signal;
    if (!canSubmit || busy.current || !signal || signal.aborted) return;
    busy.current = true;
    setSubmitting(true);
    try {
      const result = singleNode
        ? await enqueueMigration({ libraryId, rootNodeId: singleNode.id, targetProvider: target })
        : await enqueueMigrationBatch({ libraryId, rootNodeIds: nodes.map(node => node.id), targetProvider: target });
      if (signal.aborted) return;
      Toast.success(result.plannedObjects === 0
        ? translate('transfer.migrationNothingToQueue')
        : translate('transfer.migrationQueued', { count: result.plannedObjects }));
      onSuccess();
    } catch (err) {
      if (signal.aborted) return;
      runtimeLogger.error('enqueue migration failed', err);
      const unconfirmed = !singleNode && (!(err instanceof ApiResponseError) || err.status >= 500);
      Toast.error(localizeApiError(err, translate, translate(unconfirmed ? 'transfer.migrationBatchUnconfirmed' : 'transfer.migrationQueueFailed')));
    } finally {
      busy.current = false;
      if (!signal.aborted) setSubmitting(false);
    }
  };

  return (
    <CompactModal
      title={t('transfer.migrationDialog')} visible centered width={420}
      onCancel={onCancel} onOk={handleConfirm} confirmLoading={submitting}
      maskClosable={!submitting} closable={!submitting} closeOnEsc={!submitting}
      okButtonProps={{ disabled: !canSubmit }} cancelButtonProps={{ disabled: submitting }}
      okText={t(submitting ? 'transfer.migrationSubmitting' : 'transfer.migrationStart')}
      cancelText={t('transfer.cancel')}
      bodyStyle={{ maxHeight: '65vh', overflowY: 'auto' }}
    >
      <div style={{ display: 'grid', gap: 12, minWidth: 0 }}>
        {singleNode ? <Text strong style={{ overflowWrap: 'anywhere', userSelect: 'none' }}>{singleNode.name}</Text> : (
          <details>
            <summary><Text strong>{t('transfer.migrationSelection', { count: nodes.length })}</Text></summary>
            <ul style={{ paddingInlineStart: 20, overflowWrap: 'anywhere', userSelect: 'none' }}>
              {nodes.map(node => <li key={node.id}>{node.name}</li>)}
            </ul>
          </details>
        )}
        {!usage ? <Spin /> : <>
          <div>
            <Text strong size="small">{t('transfer.migrationDistribution')}</Text>
            <div style={{ marginTop: 6 }}>
              {usage.buckets && (singleNode || usage.buckets.length > 0)
                ? <StorageDistribution buckets={usage.buckets} />
                : <Text size="small" type="secondary">
                  {t(usage.buckets ? 'transfer.migrationEmptySelection' : 'files.properties.statsUnavailable')}
                </Text>}
            </div>
          </div>
          <div>
            <Text id={targetLabelId} size="small" type="secondary" style={{ display: 'block', marginBottom: 4 }}>
              {t('transfer.migrationDestination')}
            </Text>
            <StorageProviderSelect
              labelId={targetLabelId} errorId={targetError ? targetErrorId : undefined}
              value={target} onChange={setTarget} disabled={!sourceProviders.size || submitting}
              providers={directory.providers} defaultProvider={directory.defaultProvider}
              placeholder={t(directory.state === 'loading' ? 'files.create.bucketLoading' : 'transfer.migrationPickProvider')}
              getDisabledReason={provider => sourceProviders.size === 1 && sourceProviders.has(provider.alias) ? t('transfer.migrationAlreadyStored') : undefined}
            />
            {targetError && <Text id={targetErrorId} size="small" type="danger">{targetError}</Text>}
            {(!objectsByNode || singleObjects) && (
              <Text type="secondary" size="small" style={{ display: 'block', marginTop: 4 }}>
                {singleObjects ? t('transfer.migrationTotal', {
                  count: singleObjects.reduce((sum, row) => sum + row.fileCount, 0),
                  bytes: formatMigrationBytes(singleObjects.reduce((sum, row) => sum + row.totalBytes, 0), locale),
                }) : t('transfer.migrationLoadingFailed')}
              </Text>
            )}
          </div>
        </>}
      </div>
    </CompactModal>
  );
}
