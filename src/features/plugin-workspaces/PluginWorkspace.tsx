import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { toPluginThemeSnapshot } from '@/features/appearance/plugin-theme';
import { LibraryNodePickerModal, type LibraryNodePickerSelection, type SelectedTreeNode } from '@/features/file-explorer';
import { fetchNodeDetailById } from '@/features/file-explorer/services/file.api';
import { CommandExecutionCard } from '@/features/plugin-commands/CommandExecutionCard';
import { commandCommittedMutation, commandIsActive, mergeCommandProjection } from '@/features/plugin-commands/command-projection';
import { startPluginCommandRuntime } from '@/features/plugin-commands/command-runtime';
import { WorkspaceHeader } from '@/features/tool-workspace/styles';
import { pluginCommandApi } from '@/service/plugins/plugin-command.api';
import { pluginManagementApi } from '@/service/plugins/plugin-management.api';
import { pluginWorkspaceApi } from '@/service/plugins/plugin-workspace.api';
import { serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { isPluginWorkspaceAllowed } from '@/shared/plugin-management';
import type { PluginCommandExecution } from '@/shared/plugins/manual-command.types';
import type { PluginWorkspaceDestination } from '@/shared/plugins/workspace.types';
import { PluginWorkspaceBody } from './styles';

export interface PluginWorkspaceProps {
  workspaceId: string;
  libraryId: number;
  rootNodeId?: number | null;
  selectedTreeNode?: SelectedTreeNode | null;
  selectedNodeIds?: number[];
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
}
type Source = { id: number; name: string; ext?: string; parentId: number };
const sourceName = (source: Source) => source.ext && !source.name.toLowerCase().endsWith(`.${source.ext.toLowerCase()}`)
  ? `${source.name}.${source.ext}` : source.name;
const failureMessage = (code?: string): MessageKey => code === 'CONTENT_CHANGED' ? 'plugins.workspace.changed'
  : code === 'FORBIDDEN' ? 'plugins.workspace.notAllowed'
    : code === 'DESTINATION_REQUIRED' || code === 'INVALID_DESTINATION' ? 'plugins.workspace.destinationRequired'
      : 'plugins.workspace.unavailable';

function PluginWorkspaceInner({ workspaceId, libraryId, rootNodeId, selectedTreeNode, selectedNodeIds, onRefreshDirectory }: PluginWorkspaceProps) {
  const { t } = useI18n();
  const catalog = React.useSyncExternalStore(pluginManagementApi.subscribe, pluginManagementApi.getSnapshot);
  const appearance = React.useContext(AppearanceViewContext);
  const { nativeViewsObscured } = useLibraryWorkspaceControls();
  const initialSource = selectedTreeNode?.libraryId === libraryId && selectedTreeNode.type === 'file'
    && (!selectedNodeIds?.length || selectedNodeIds.length === 1 && selectedNodeIds[0] === selectedTreeNode.id) ? selectedTreeNode : null;
  const [source, setSource] = React.useState<Source | null>(initialSource);
  const [destination, setDestination] = React.useState<{ id: number; label?: string } | null>(() => initialSource?.parentId
    ? { id: initialSource.parentId } : rootNodeId ? { id: rootNodeId, label: '/' } : null);
  const [fileName, setFileName] = React.useState('');
  const [picker, setPicker] = React.useState<'source' | 'destination' | null>(null);
  const [wantsOpen, setWantsOpen] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const [loadingSource, setLoadingSource] = React.useState(false);
  const [showReview, setShowReview] = React.useState(false);
  const [preparing, setPreparing] = React.useState<string | null>(null);
  const [executions, setExecutions] = React.useState<PluginCommandExecution[]>([]);
  const [pending, setPending] = React.useState('');
  const [error, setError] = React.useState<MessageKey | null>(null);
  const client = React.useRef<string | null>(null);
  const container = React.useRef<HTMLDivElement>(null);
  const layout = React.useRef<() => void>(() => undefined);
  const generation = React.useRef(0);
  const sourceGeneration = React.useRef(0);
  const revisions = React.useRef(new Map<string, number>());
  const refresh = React.useRef(onRefreshDirectory); refresh.current = onRefreshDirectory;
  const { accountScope, backendScope } = pluginCommandApi.scope(libraryId).ownerScope;
  const scope = React.useMemo(() => ({ libraryId, ownerScope: { accountScope, backendScope } }), [accountScope, backendScope, libraryId]);
  const ownerKey = serializeAgentOwnerScope(scope.ownerScope);
  const plugin = catalog?.plugins.find(item => item.workspaces?.some(workspace => workspace.id === workspaceId));
  const workspace = plugin?.workspaces?.find(item => item.id === workspaceId);
  const command = plugin?.commands?.find(item => item.id === workspace?.commandId);
  const tool = plugin?.agentTools?.find(item => item.id === command?.toolId);
  const allowed = Boolean(plugin && workspace && !catalog?.settingsRecoveryRequired
    && !(catalog?.safeMode && plugin.source === 'local') && isPluginWorkspaceAllowed(plugin, workspace));
  const fingerprint = plugin?.fingerprint;
  const pluginId = plugin?.id;
  const commandId = command?.id;
  const output = tool?.kind === 'file-output';
  const sourceId = source?.id;
  const active = executions.some(item => commandIsActive(item.status));
  const locked = Boolean(preparing || pending || active);
  const hidden = Boolean(nativeViewsObscured) || showReview || picker !== null || !ready;
  const hiddenRef = React.useRef(hidden); hiddenRef.current = hidden;
  const latestDestination = React.useRef<PluginWorkspaceDestination | null>(null);
  const syncedDestination = React.useRef('');
  latestDestination.current = output && destination && fileName.trim() ? { parentId: destination.id, fileName: fileName.trim() } : null;
  const themeRevision = React.useRef(0);
  const theme = React.useMemo(() => toPluginThemeSnapshot(appearance, ++themeRevision.current), [appearance]);
  const latestTheme = React.useRef(theme); latestTheme.current = theme;

  const accept = React.useCallback((execution: PluginCommandExecution, live: boolean) => {
    if (execution.commandId !== commandId || execution.source.pluginId !== pluginId || execution.libraryId !== libraryId
      || serializeAgentOwnerScope(execution.ownerScope) !== ownerKey || !pluginCommandApi.isCurrentScope(execution)
      || (revisions.current.get(execution.id) ?? -1) >= execution.revision) return;
    revisions.current.set(execution.id, execution.revision);
    setExecutions(current => mergeCommandProjection(current, execution));
    if (commandIsActive(execution.status)) setShowReview(true);
    if (live) for (const id of commandCommittedMutation(execution)?.parentIds ?? []) {
      const current = generation.current;
      void Promise.resolve().then(() => refresh.current?.(id)).catch(() => {
        if (current === generation.current) setError('plugins.command.refreshFailed');
      });
    }
  }, [commandId, libraryId, ownerKey, pluginId]);

  React.useEffect(() => {
    const current = ++generation.current;
    startPluginCommandRuntime(); pluginManagementApi.start();
    const unsubscribe = pluginCommandApi.subscribe(execution => { if (current === generation.current) accept(execution, true); });
    void pluginCommandApi.list(libraryId).then(items => {
      if (current !== generation.current) return;
      for (const item of items) accept(item, false);
    }).catch(() => { if (current === generation.current) setError('plugins.workspace.historyFailed'); });
    return () => { generation.current += 1; sourceGeneration.current += 1; unsubscribe(); };
  }, [accept, libraryId]);

  React.useEffect(() => {
    if (!wantsOpen || !allowed || !sourceId) return;
    const id = crypto.randomUUID(); client.current = id;
    syncedDestination.current = '';
    let disposed = false;
    setReady(false); setError(null);
    const updateLayout = () => {
      if (disposed) return;
      const rect = container.current?.getBoundingClientRect();
      void pluginWorkspaceApi.layout(id, hiddenRef.current || !rect ? null
        : { x: rect.x, y: rect.y, width: rect.width, height: rect.height }).catch(() => undefined);
    };
    layout.current = updateLayout;
    const stop = pluginWorkspaceApi.subscribe(event => {
      if (disposed || event.clientId !== id) return;
      if (event.type === 'preparing') {
        hiddenRef.current = true; updateLayout();
        setPreparing(event.requestId); setShowReview(true); setError(null);
      } else if (event.type === 'execution') {
        setPreparing(null); setShowReview(true);
        void pluginCommandApi.list(libraryId).then(items => { if (!disposed) for (const item of items) accept(item, false); }).catch(() => undefined);
      } else if (event.type === 'error') {
        setPreparing(null); setError(failureMessage(event.code));
      } else {
        setReady(false); setWantsOpen(false); setPreparing(null);
        if (event.reason !== 'closed') setError('plugins.workspace.stopped');
      }
    });
    const observer = new ResizeObserver(updateLayout);
    if (container.current) observer.observe(container.current);
    window.addEventListener('resize', updateLayout); window.addEventListener('scroll', updateLayout, true);
    void pluginWorkspaceApi.open({ clientId: id, workspaceId, libraryId, nodeId: sourceId, theme: latestTheme.current,
      ...(latestDestination.current ? { destination: latestDestination.current } : {}) }).then(async result => {
      if (disposed) { void pluginWorkspaceApi.close(id).catch(() => undefined); return; }
      if (!result.ok) { setError(failureMessage(result.code)); setWantsOpen(false); return; }
      const nextDestination = latestDestination.current;
      await pluginWorkspaceApi.destination(id, nextDestination);
      if (!disposed) { syncedDestination.current = JSON.stringify(nextDestination); setReady(true); }
    }).catch(() => { if (!disposed) { setError('plugins.workspace.startFailed'); setWantsOpen(false); } });
    return () => {
      disposed = true; stop(); observer.disconnect(); window.removeEventListener('resize', updateLayout); window.removeEventListener('scroll', updateLayout, true);
      if (client.current === id) { client.current = null; layout.current = () => undefined; }
      void pluginWorkspaceApi.close(id).catch(() => undefined);
    };
  }, [accept, allowed, fingerprint, libraryId, ownerKey, retry, sourceId, wantsOpen, workspaceId]);

  React.useLayoutEffect(() => { layout.current(); }, [hidden]);
  React.useEffect(() => { if (client.current && ready) void pluginWorkspaceApi.theme(client.current, theme).catch(() => undefined); }, [ready, theme]);
  React.useEffect(() => {
    if (!client.current || !ready || locked) return;
    const current = generation.current;
    const nextDestination = latestDestination.current, identity = JSON.stringify(nextDestination);
    if (identity === syncedDestination.current) return;
    void pluginWorkspaceApi.destination(client.current, nextDestination).then(() => {
      if (current === generation.current) syncedDestination.current = identity;
    }).catch(() => {
      if (current === generation.current) setError('plugins.workspace.destinationFailed');
    });
  }, [destination?.id, fileName, locked, ready]);

  const chooseSource = async (nodeId: number) => {
    const current = ++sourceGeneration.current;
    setLoadingSource(true); setWantsOpen(false); setError(null);
    try {
      const node = await fetchNodeDetailById(nodeId);
      if (current !== sourceGeneration.current || !pluginCommandApi.isCurrentScope(scope)) return;
      if (node.libraryId !== libraryId || node.type !== 'file') throw new Error('invalid source');
      setSource(node);
      if (node.parentId > 0) setDestination({ id: node.parentId });
    } catch { if (current === sourceGeneration.current) setError('plugins.workspace.invalidSource'); }
    finally { if (current === sourceGeneration.current) setLoadingSource(false); }
  };
  const confirmPicker = (selection: LibraryNodePickerSelection) => {
    if (selection.node.libraryId !== libraryId) { setPicker(null); return; }
    if (picker === 'destination' && selection.node.type === 'dir') setDestination({ id: selection.node.id, label: selection.pathLabel });
    else if (picker === 'source' && selection.node.type === 'file') void chooseSource(selection.node.id);
    setPicker(null);
  };
  const act = async (execution: PluginCommandExecution, action: 'approve' | 'cancel' | 'reconcile') => {
    const current = generation.current, key = `${action}:${execution.id}`;
    setPending(key); setError(null);
    try {
      const updated = await pluginCommandApi[action]({ libraryId, executionId: execution.id, expectedRevision: execution.revision });
      if (current === generation.current) accept(updated, true);
    } catch { if (current === generation.current) setError('plugins.command.actionFailed'); }
    finally { if (current === generation.current) setPending(value => value === key ? '' : value); }
  };
  const treeIds = selectedNodeIds?.length ? selectedNodeIds : selectedTreeNode?.type === 'file' ? [selectedTreeNode.id] : [];
  return <>
    <WorkspaceHeader><div className="header-copy"><div className="header-title">{workspace?.title ?? t('plugins.workspace.title')}</div>
      <div className="header-desc">{t('plugins.workspace.description')}</div></div></WorkspaceHeader>
    <PluginWorkspaceBody>
      <div className="workspace-resource-bar">
        <div className="field"><strong>{t('plugins.workspace.source')}</strong><span className="source-label">{source ? sourceName(source) : t('plugins.workspace.noSource')}</span>
          <div className="actions"><button type="button" disabled={locked || loadingSource} onClick={() => setPicker('source')}>{t('plugins.command.selectFile')}</button>
            <button type="button" disabled={locked || loadingSource || treeIds.length !== 1} onClick={() => void chooseSource(treeIds[0])}>{t('plugins.command.useTreeSelection')}</button></div></div>
        {output && <div className="field"><strong>{t('plugins.command.saveNew')}</strong><div className="actions"><span>{destination ? destination.label ?? t('plugins.command.sourceParent', { id: destination.id }) : t('plugins.workspace.noDestination')}</span>
          <button type="button" disabled={locked} onClick={() => setPicker('destination')}>{t('plugins.command.selectFolder')}</button></div>
          <label htmlFor="plugin-workspace-filename">{t('plugins.command.fileName')}</label><input id="plugin-workspace-filename" value={fileName} maxLength={240} disabled={locked}
            placeholder={t('plugins.command.exampleJson')} onChange={event => setFileName(event.target.value)} /></div>}
      </div>
      <div className="actions workspace-host-status">
        <button type="button" className="primary" disabled={!allowed || !source || locked || loadingSource} onClick={() => { setShowReview(false); setWantsOpen(true); setRetry(value => value + 1); }}>{ready ? t('plugins.workspace.reopen') : t('plugins.workspace.open')}</button>
        {executions.length > 0 && !showReview && <button type="button" onClick={() => setShowReview(true)}>{t('plugins.command.history')}</button>}
        {showReview && <button type="button" disabled={locked} onClick={() => { setShowReview(false); setError(null); }}>{t('plugins.workspace.edit')}</button>}
        {loadingSource && <span role="status">{t('plugins.command.loadingFile')}</span>}
        {wantsOpen && !ready && <span role="status">{t('plugins.workspace.loading')}</span>}
      </div>
      {error && <div role="alert" className="error workspace-host-status">{t(error)}</div>}
      {!allowed && <p role="status">{t('plugins.workspace.permissions')}</p>}
      <div className="workspace-stage">
        <div ref={container} className="workspace-plugin-view" aria-hidden={hidden} style={{ display: showReview ? 'none' : undefined }}>
          {!ready && !wantsOpen && <p className="workspace-empty muted">{t('plugins.workspace.empty')}</p>}
        </div>
        {showReview && <div className="workspace-review" aria-label={t('plugins.workspace.review')}>
          {preparing && <p role="status">{t('plugins.workspace.preparing')}</p>}
          {executions.slice(0, 10).map(execution => <CommandExecutionCard key={execution.id} execution={execution}
            busy={pending === `cancel:${execution.id}` || pending === `reconcile:${execution.id}` || (pending === `approve:${execution.id}` && execution.status === 'awaiting-approval')}
            onApprove={() => void act(execution, 'approve')} onCancel={() => void act(execution, 'cancel')} onReconcile={() => void act(execution, 'reconcile')} />)}
          {executions.length > 10 && <p className="muted">{t('plugins.workspace.olderHistory')}</p>}
        </div>}
      </div>
    </PluginWorkspaceBody>
    <LibraryNodePickerModal libraryId={libraryId} visible={picker !== null} displayMode={picker === 'destination' ? 'folders' : 'files'}
      title={picker === 'destination' ? t('plugins.command.chooseDestination') : t('plugins.command.chooseSource')} onCancel={() => setPicker(null)} onConfirm={confirmPicker} />
  </>;
}

export default function PluginWorkspace(props: PluginWorkspaceProps) {
  const { t } = useI18n();
  if (!pluginWorkspaceApi.available() || !pluginCommandApi.available()) return <PluginWorkspaceBody>{t('plugins.workspace.desktopOnly')}</PluginWorkspaceBody>;
  let key: string;
  try { key = `${serializeAgentOwnerScope(pluginCommandApi.scope(props.libraryId).ownerScope)}:${props.libraryId}:${props.workspaceId}`; }
  catch { return <PluginWorkspaceBody>{t('plugins.workspace.signIn')}</PluginWorkspaceBody>; }
  return <PluginWorkspaceInner key={key} {...props} />;
}
