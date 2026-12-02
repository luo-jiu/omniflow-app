import { getDateTimeFormatter, getListFormatter, getNumberFormatter, type AppLocale, type MessageKey, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { pluginManagementApi as api } from '@/service/plugins/plugin-management.api';
import type { ManagedPlugin, PluginInstallReview, PluginManagementAction } from '@/shared/plugin-management';
import { AppearanceControlContext } from '@/features/appearance/appearance.context';
import { defaultSelection } from '@/features/appearance/appearance-storage';
import { openCompactConfirm } from '@/components/ui/compact-confirm';
import { buttonStyles, focusVisibleStyles, surfaceStyles, textToneStyles } from '@/components/ui/theme-foundation-styles';
import type { PluginFileOutputMediaType, PluginToolContribution } from '../../../packages/plugin-sdk/index.js';
function formatBytes(bytes: number, locale: AppLocale): string {
  const number = getNumberFormatter(locale);
  if (bytes >= 1024 ** 2) {
    const digits = bytes % (1024 ** 2) ? 1 : 0;
    const decimal = getNumberFormatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
    return `${decimal.format(bytes / (1024 ** 2))} MiB`;
  }
  if (bytes >= 1024) return `${number.format(Math.round(bytes / 1024))} KiB`;
  return `${number.format(bytes)} B`;
}

function outputCapabilityDescription(tools: PluginToolContribution[] | undefined, locale: AppLocale, t: Translate): string {
  const output = tools?.find(tool => tool.kind === 'file-output');
  if (!output || output.kind !== 'file-output') return t('plugins.permission.outputDescription');
  const formats = output.output.mediaTypes.map((type: PluginFileOutputMediaType) =>
    type === 'text/csv' ? 'CSV' : type === 'application/json' ? 'JSON' : type);
  const media = getListFormatter(locale, { type: 'disjunction', style: 'narrow' }).format(formats);
  return t('plugins.permission.outputFormat', { media, max: formatBytes(output.output.maxBytes, locale) });
}

const Page=styled.section`
  ${textToneStyles('primary')}
  font-size:13px;line-height:1.6;padding:16px;max-width:1040px;margin:auto;
  h2{font-size:18px;margin:0}h3{font-size:14px;margin:0}p{margin:6px 0}header,.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}header{justify-content:space-between;margin-bottom:16px}
  article,.review,.recovery{
    ${surfaceStyles('panel')}
    border:1px solid var(--app-border-strong);border-radius:10px;padding:14px;margin:12px 0;
  }
  button{
    border:1px solid transparent;
    ${buttonStyles('secondary')}
    min-height:28px;padding:3px 12px;border-radius:6px;cursor:pointer;
  }
  header>div{min-width:0;max-width:100%}h3,small,p{overflow-wrap:anywhere}
  small{${textToneStyles('secondary')}}
  code{overflow-wrap:anywhere;font-size:11px}details{margin-top:8px}li{overflow-wrap:anywhere}
  details summary{${focusVisibleStyles}}
  .error{color:var(--app-danger-text)}.recovery{border-color:var(--app-focus-border)}
`;

const CONFIRMATIONS = {
  uninstall: ['plugins.action.confirmUninstall', 'plugins.action.uninstallDescription'],
  rollback: ['plugins.action.confirmRollback', 'plugins.action.rollbackDescription'],
  'clear-data': ['plugins.action.confirmClear', 'plugins.action.clearDescription'],
} as const satisfies Partial<Record<PluginManagementAction, [MessageKey, MessageKey]>>;

const PERMISSIONS = new Map<string, MessageKey>([
  ['resource.read', 'plugins.permission.read'],
  ['resource.rename.propose', 'plugins.permission.rename'],
  ['resource.output.propose', 'plugins.permission.output'],
  ['agent.tools', 'plugins.permission.tools'],
  ['directory.read', 'plugins.permission.directory'],
]);

const approvals = [
  {
    permission: 'resource.read', approvedKey: 'readApproved',
    approve: 'approve-read', revoke: 'revoke-read',
    approveLabel: 'plugins.action.approveRead', revokeLabel: 'plugins.action.revokeRead', pending: 'plugins.status.pendingRead',
  },
  {
    permission: 'resource.rename.propose', approvedKey: 'renameApproved',
    approve: 'approve-rename', revoke: 'revoke-rename',
    approveLabel: 'plugins.action.approveRename', revokeLabel: 'plugins.action.revokeRename', pending: 'plugins.status.pendingRename',
  },
  {
    permission: 'resource.output.propose', approvedKey: 'outputApproved',
    approve: 'approve-output', revoke: 'revoke-output',
    approveLabel: 'plugins.action.approveOutput', revokeLabel: 'plugins.action.revokeOutput', pending: 'plugins.status.pendingOutput',
  },
  {
    permission: 'agent.tools', approvedKey: 'toolApproved',
    approve: 'approve-tools', revoke: 'revoke-tools',
    approveLabel: 'plugins.action.approveTools', revokeLabel: 'plugins.action.revokeTools', pending: 'plugins.status.pendingTool',
  },
] as const satisfies ReadonlyArray<{
  permission: string; approvedKey: keyof ManagedPlugin; approve: PluginManagementAction; revoke: PluginManagementAction;
  approveLabel: MessageKey; revokeLabel: MessageKey; pending: MessageKey;
}>;

function PluginEntry({ plugin, busy, onAction }: {
  plugin: ManagedPlugin;
  busy: boolean;
  onAction: (id: string, action: PluginManagementAction) => void;
}) {
  const { locale, t } = useI18n();
  const list = getListFormatter(locale, { type: 'conjunction', style: 'narrow' });
  const hasPermission = (permission: string) => plugin.permissions.includes(permission);
  const hasOutput = hasPermission('resource.output.propose');
  const hasRename = hasPermission('resource.rename.propose');
  const agentEnabled = Boolean(plugin.agentTools?.length && hasPermission('agent.tools'));
  const capability = hasOutput
    ? outputCapabilityDescription(plugin.agentTools, locale, t)
    : t(hasRename ? 'plugins.permission.renameDescription'
      : hasPermission('directory.read') ? 'plugins.permission.directoryDescription'
      : hasPermission('resource.read') ? 'plugins.permission.readDescription' : 'plugins.permission.noneDescription');
  const availableApprovals = approvals.filter(({ permission }) =>
    permission === 'agent.tools' ? agentEnabled : hasPermission(permission));
  const status = plugin.blockedReason ? 'plugins.status.blocked' : !plugin.enabled ? 'plugins.status.disabled'
    : plugin.running ? 'plugins.status.running' : 'plugins.status.enabled';
  const statuses = [
    t(status, { count: plugin.running }),
    ...availableApprovals.filter(control => !plugin[control.approvedKey]).map(control => t(control.pending)),
  ];
  const installedAt = new Date(plugin.installedAt);
  const date = Number.isFinite(installedAt.getTime())
    ? getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(installedAt)
    : plugin.installedAt;
  return (
    <article aria-label={t('plugins.management.plugin', { id: plugin.id })}>
      <header>
        <div>
          <h3>{plugin.viewers[0]?.title ?? plugin.agentTools?.[0]?.title ?? plugin.id}</h3>
          <small>{plugin.id} · {plugin.version} · {t(plugin.source === 'bundled' ? 'plugins.status.bundled' : 'plugins.status.local')}</small>
        </div>
        <span role="status">{statuses.join(' · ')}</span>
      </header>
      {plugin.blockedReason && <details>
        <summary>{t('plugins.management.diagnostic')}</summary><p>{plugin.blockedReason}</p>
      </details>}
      <p>{t('plugins.permission.description', { description: capability })}</p>
      {agentEnabled && <p>{t(hasOutput ? 'plugins.permission.agentOutput'
        : hasRename ? 'plugins.permission.agentRename' : 'plugins.permission.agentRead')}</p>}
      {!!plugin.commands?.length && <p>{t('plugins.permission.manual')}</p>}
      {!!plugin.workspaces?.length && <p>{t('plugins.permission.workspace')}</p>}
      <div className="actions">
        <button disabled={busy} onClick={() => onAction(plugin.id, plugin.enabled ? 'disable' : 'enable')}>
          {t(plugin.enabled ? 'plugins.action.disable' : 'plugins.action.enable')}
        </button>
        {availableApprovals.map(control => {
          const approved = plugin[control.approvedKey];
          return <button key={control.permission} disabled={busy} onClick={() => onAction(plugin.id, approved ? control.revoke : control.approve)}>
            {t(approved ? control.revokeLabel : control.approveLabel)}
          </button>;
        })}
        {plugin.previousVersion && <button disabled={busy} onClick={() => onAction(plugin.id, 'rollback')}>
          {t('plugins.action.rollback', { version: plugin.previousVersion })}
        </button>}
        {plugin.source === 'local' && <button disabled={busy} onClick={() => onAction(plugin.id, 'uninstall')}>{t('plugins.action.uninstall')}</button>}
        <button disabled={busy} onClick={() => onAction(plugin.id, 'clear-data')}>{t('plugins.action.clear')}</button>
      </div>
      <details>
        <summary>{t('plugins.details.title')}</summary>
        <p>{t('plugins.details.installedAt', { time: date })}</p>
        <code>{plugin.fingerprint}</code>
        <ul>
          {plugin.viewers.map(viewer => <li key={viewer.id}>{t('plugins.details.viewer', {
            id: viewer.id,
            format: viewer.directoryTypes ? t('plugins.details.comic') : list.format(viewer.extensions.map(ext => '.' + ext)),
          })}</li>)}
          {plugin.agentTools?.map(tool => <li key={tool.id}>{t('plugins.details.tool', {
            id: tool.id, description: tool.description,
          })}</li>)}
          {plugin.commands?.map(command => <li key={command.id}>{t('plugins.details.command', {
            id: command.id, title: command.title,
            locations: list.format(command.locations.map(location => t(location === 'file-menu' ? 'plugins.details.fileMenu' : 'plugins.details.toolsWorkspace'))),
          })}</li>)}
          {plugin.workspaces?.map(workspace => <li key={workspace.id}>{t('plugins.details.workspace', {
            id: workspace.id, title: workspace.title,
          })}</li>)}
        </ul>
      </details>
    </article>
  );
}

export default function PluginManagement({ onBack }: { onBack: () => void }) {
  const { locale, t } = useI18n();
  const catalog = useSyncExternalStore(api.subscribe, api.getSnapshot);
  const loadError = useSyncExternalStore(api.subscribe, api.getError);
  const appearance = useContext(AppearanceControlContext);
  const [review, setReview] = useState<PluginInstallReview | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ diagnostic: string } | null>(null);
  const list = getListFormatter(locale, { type: 'conjunction', style: 'narrow' });
  const permissionList = (permissions: readonly string[]) => list.format(permissions.map(permission => {
    const key = PERMISSIONS.get(permission);
    return key ? t(key) : permission;
  }));

  useEffect(() => { api.start(); }, []);
  useEffect(() => () => { if (review) void api.discard(review.ticket); }, [review]);

  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure({ diagnostic: error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') : '' });
    } finally {
      setBusy(false);
    }
  }

  function handleAction(id: string, action: PluginManagementAction) {
    if (action === 'uninstall' || action === 'clear-data' || action === 'rollback') {
      const [title, content] = CONFIRMATIONS[action];
      openCompactConfirm({
        title: t(title), content: t(content), okText: t('files.picker.confirm'), cancelText: t('common.cancel'),
        onOk: () => run(() => api.action(id, action)),
      });
    } else {
      void run(() => api.action(id, action));
    }
  }

  if (!api.available()) return <Page>
    <button onClick={onBack}>{t('plugins.management.back')}</button>
    <h2>{t('plugins.management.title')}</h2>
    <p>{t('plugins.management.unavailable')}</p>
  </Page>;

  return (
    <Page aria-busy={!catalog && !loadError || undefined}>
      <header>
        <div><h2>{t('plugins.management.title')}</h2><small>{t('plugins.management.subtitle')}</small></div>
        <div className="actions">
          <button disabled={busy} onClick={onBack}>{t('plugins.management.back')}</button>
          <button disabled={busy} onClick={() => void run(async () => {
            const next = await api.choose();
            if (next) setReview(next);
          })}>{t('plugins.management.install')}</button>
          <button disabled={busy} onClick={() => void api.refresh()}>{t('files.menu.refresh')}</button>
        </div>
      </header>
      <div className="recovery">
        <h3>{t('plugins.recovery.title')}</h3>
        <p>{t(catalog?.safeMode ? 'plugins.recovery.safe' : 'plugins.recovery.normal')}</p>
        {catalog?.recoveryReason && <p role="status">{catalog.recoveryReason}</p>}
        <div className="actions">
          <button disabled={busy || !catalog} onClick={() => void run(() => api.safeMode(!catalog?.safeMode))}>
            {t(catalog?.safeMode ? 'plugins.recovery.exit' : 'plugins.recovery.enter')}
          </button>
          <button disabled={busy || !appearance} onClick={() => {
            if (appearance) appearance.confirm(appearance.preview(defaultSelection()));
          }}>{t('plugins.recovery.restoreAppearance')}</button>
        </div>
      </div>
      {catalog?.settingsRecoveryRequired && <div className="recovery">
        <p>{t('plugins.recovery.corrupt')}</p>
        <button disabled={busy} onClick={() => openCompactConfirm({
          title: t('plugins.recovery.confirmRepair'), content: t('plugins.recovery.repairDescription'),
          okText: t('plugins.recovery.repairAction'), cancelText: t('common.cancel'), onOk: () => run(() => api.repairSettings()),
        })}>{t('plugins.recovery.repair')}</button>
      </div>}
      {(failure || loadError) && <>
        <p className="error" role="alert">{t(failure ? 'plugins.management.actionFailed' : 'plugins.management.loadFailed')}</p>
        {(failure?.diagnostic || loadError) && <details>
          <summary>{t('plugins.management.diagnostic')}</summary><p>{failure?.diagnostic || loadError}</p>
        </details>}
      </>}
      {busy && <p role="status">{t('plugins.management.working')}</p>}
      {review && <div className="review" aria-label={t('plugins.review.title')}>
        <h3>{t(review.previousVersion ? 'plugins.review.update' : 'plugins.review.install', { id: review.id })}</h3>
        <p>{review.previousVersion && `${review.previousVersion} → `}{review.version}</p>
        <p>{t('plugins.review.source', { file: review.fileName })}</p>
        <p>{t('plugins.review.permissions', {
          requested: permissionList(review.permissions) || t('plugins.review.noRead'),
          added: permissionList(review.addedPermissions) || t('plugins.review.none'),
        })}</p>
        <p><code>SHA-256 {review.fingerprint}</code></p>
        <p>{t('plugins.review.expiry')}</p>
        <div className="actions">
          <button disabled={busy} onClick={() => void run(async () => {
            await api.commit(review.ticket);
            setReview(null);
          })}>{t(review.previousVersion ? 'plugins.review.confirmUpdate' : 'plugins.review.confirmInstall')}</button>
          <button disabled={busy} onClick={() => void run(async () => {
            await api.discard(review.ticket);
            setReview(null);
          })}>{t('common.cancel')}</button>
        </div>
      </div>}
      {catalog?.plugins.length === 0 && <p>{t('plugins.management.empty')}</p>}
      {catalog?.plugins.map(plugin => <PluginEntry key={plugin.id} plugin={plugin} busy={busy} onAction={handleAction} />)}
      <details>
        <summary>{t('plugins.logs.title', { count: 128 })}</summary>
        {!catalog?.logs.length ? <p>{t('plugins.logs.empty')}</p> : <ul>
          {[...catalog.logs].reverse().map((log, index) => <li key={index}>{[
            log.time, log.pluginId ?? t('plugins.logs.host'), log.action, log.code,
            log.instanceId && t('plugins.logs.instance', { id: log.instanceId.slice(0, 8) }),
            log.requestTag && t('plugins.logs.request', { id: log.requestTag }),
          ].filter(Boolean).join(' · ')}</li>)}
        </ul>}
      </details>
    </Page>
  );
}
