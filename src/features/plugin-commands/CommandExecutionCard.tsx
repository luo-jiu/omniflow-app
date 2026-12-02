import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import type { PluginCommandExecution, PluginCommandNotice, PluginCommandStatus } from '@/shared/plugins/manual-command.types';
import { commandIsActive } from './command-projection';

const statusLabels: Record<PluginCommandStatus, MessageKey> = {
  preparing: 'plugins.execution.preparing', 'awaiting-approval': 'plugins.execution.awaiting', executing: 'plugins.execution.executing', completed: 'plugins.execution.completed',
  failed: 'plugins.execution.failed', cancelled: 'plugins.execution.cancelled', interrupted: 'plugins.execution.interrupted', 'commit-unknown': 'plugins.execution.unknown',
};

const notices = new Map<PluginCommandNotice, MessageKey>([
  ['cancelled-before-write', 'plugins.execution.cancelledBeforeWrite'],
  ['preparation-failed', 'plugins.execution.preparationFailed'],
  ['read-completed', 'plugins.execution.readCompleted'],
  ['preview-changed', 'plugins.execution.previewChanged'],
  ['interrupted', 'plugins.execution.restarted'],
]);

interface Props {
  execution: PluginCommandExecution;
  busy: boolean;
  onApprove: () => void;
  onCancel: () => void;
  onReconcile: () => void;
}

export function CommandExecutionCard({ execution, busy, onApprove, onCancel, onReconcile }: Props) {
  const { t } = useI18n();
  const action = execution.action;
  const waiting = execution.status === 'awaiting-approval';
  const notice = execution.notice && notices.get(execution.notice);
  const resultMessage = notice ? t(notice) : execution.message || execution.result?.message;
  const fileOutput = action?.kind === 'plugin.file-output' ? action : undefined;
  const rename = action?.kind === 'plugin.rename' ? action : undefined;
  const data = execution.result?.data as Record<string, unknown> | undefined;
  const destination = data?.destination as Record<string, unknown> | undefined;
  const committedNodeId = execution.status === 'completed' && execution.result?.ok && fileOutput
    && data?.uploadCommitState === 'committed' && destination?.kind === 'library'
    && Number.isSafeInteger(destination.nodeId) && Number(destination.nodeId) > 0 ? Number(destination.nodeId) : null;
  return <section className="execution-card" aria-label={t('plugins.execution.label', { title: execution.title })}>
    <div className="execution-heading"><strong>{execution.title}</strong><span role="status">{t(statusLabels[execution.status])}</span></div>
    <div className="muted">{execution.source.pluginId} · {execution.source.pluginVersion}</div>
    {execution.preview && (!waiting || !action) && <p>{execution.preview.description}</p>}
    {execution.preview?.details?.length ? <dl>{execution.preview.details.map((detail, index) => <div className="detail-row" key={index}>
      <dt>{detail.kind === 'source-file' ? t('plugins.workspace.source')
        : detail.kind === 'target-folder' ? t('plugins.execution.destination') : detail.label}</dt>
      <dd>{detail.value}</dd>
    </div>)}</dl> : null}
    {rename && <>
      <div>{t('plugins.execution.fileCount', { count: rename.items.length })}</div>
      <div className="rename-list" tabIndex={0} aria-label={t('plugins.execution.renameList')}><table>
        <thead><tr><th>{t('plugins.execution.oldName')}</th><th>{t('plugins.execution.newName')}</th></tr></thead>
        <tbody>{rename.items.map(item => <tr key={item.nodeId}><td>{item.oldName}</td><td>{item.newName}</td></tr>)}</tbody>
      </table></div>
    </>}
    {fileOutput && <dl>
      <dt>{t('plugins.workspace.source')}</dt><dd>#{fileOutput.sourceNodeId}</dd>
      <dt>{t('plugins.execution.newFile')}</dt><dd>{fileOutput.fileName}</dd>
      <dt>{t('plugins.execution.destination')}</dt><dd>#{fileOutput.parentId}</dd>
      <dt>{t('plugins.execution.provider')}</dt><dd>{fileOutput.providerId}</dd>
      <dt>{t('plugins.execution.formatSize')}</dt><dd>{t('plugins.execution.size', { type: fileOutput.mediaType, bytes: fileOutput.sizeBytes })}</dd>
      <dt>{t('plugins.execution.hash')}</dt><dd className="hash">{fileOutput.sha256}</dd>
    </dl>}
    {action && <details><summary>{t('plugins.execution.identifiers')}</summary><dl>
      {'operationId' in action && <><dt>{t('plugins.execution.operationId')}</dt><dd className="hash">{action.operationId}</dd></>}
      <dt>{t('plugins.execution.fingerprint')}</dt><dd className="hash">{execution.source.packageFingerprint}</dd>
    </dl></details>}
    {waiting && <p>{t(fileOutput ? 'plugins.execution.outputEffect' : 'plugins.execution.renameEffect')}</p>}
    {resultMessage && <p className={execution.status === 'failed' ? 'error' : ''}>{resultMessage}</p>}
    {committedNodeId && <p>{t('plugins.execution.created', { name: fileOutput!.fileName, id: committedNodeId })}</p>}
    {!action && execution.result?.data !== undefined && <pre className="read-result">{JSON.stringify(execution.result.data, null, 2)}</pre>}
    {execution.status === 'commit-unknown' && <p>{t('plugins.execution.reconcileHint')}</p>}
    {execution.receiptChecks?.length ? <div className="muted">{t('plugins.execution.recentCheck', { state: t(execution.receiptChecks.at(-1)!.state === 'committed' ? 'plugins.execution.committed' : 'plugins.execution.pending') })}</div> : null}
    <div className="actions">
      {waiting && <button type="button" className="primary" disabled={busy} onClick={onApprove}>{t('plugins.execution.approve')}</button>}
      {commandIsActive(execution.status) && <button type="button" disabled={busy} onClick={onCancel}>{t(waiting ? 'plugins.execution.reject' : 'plugins.execution.cancel')}</button>}
      {execution.status === 'commit-unknown' && <button type="button" disabled={busy} onClick={onReconcile}>{t('plugins.execution.check')}</button>}
    </div>
  </section>;
}
