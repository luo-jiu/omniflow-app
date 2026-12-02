import type { MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { LibraryNodePickerModal, type LibraryNodePickerSelection, type SelectedTreeNode } from '@/features/file-explorer';
import { fetchNodeDetailById } from '@/features/file-explorer/services/file.api';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { WorkspaceHeader } from '@/features/tool-workspace/styles';
import { pluginCommandApi } from '@/service/plugins/plugin-command.api';
import { pluginManagementApi } from '@/service/plugins/plugin-management.api';
import { serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import { isPluginCommandAllowed } from '@/shared/plugin-management';
import type { PluginCommandExecution } from '@/shared/plugins/manual-command.types';
import { CommandExecutionCard } from './CommandExecutionCard';
import { CommandParameterForm } from './CommandParameterForm';
import { CommandValidationError, commandParameterSchema, initialCommandValue, parseCommandValue } from './command-form';
import { commandCommittedMutation, commandIsActive, mergeCommandProjection } from './command-projection';
import { startPluginCommandRuntime } from './command-runtime';
import type { PluginCommandOpenRequest } from './command-open-request';
import { CommandWorkspaceBody } from './styles';

export type { PluginCommandOpenRequest } from './command-open-request';
export interface PluginCommandWorkspaceProps {
  libraryId: number;
  rootNodeId?: number | null;
  selectedTreeNode?: SelectedTreeNode | null;
  selectedNodeIds?: number[];
  request?: PluginCommandOpenRequest | null;
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
}
type Source = { id: number; name: string; ext?: string; parentId: number };
const fileName = (node: Source) => node.ext && !node.name.toLowerCase().endsWith(`.${node.ext.toLowerCase()}`) ? `${node.name}.${node.ext}` : node.name;

function PluginCommandWorkspaceInner({ libraryId, rootNodeId, selectedTreeNode, selectedNodeIds, request, onRefreshDirectory }: PluginCommandWorkspaceProps) {
  const { t } = useI18n();
  const catalog = React.useSyncExternalStore(pluginManagementApi.subscribe, pluginManagementApi.getSnapshot);
  const [commandId, setCommandId] = React.useState(request?.commandId ?? '');
  const [parameters, setParameters] = React.useState<unknown>({});
  const [sources, setSources] = React.useState<Source[]>([]);
  const [destination, setDestination] = React.useState<{ id: number; label?: string } | null>(rootNodeId ? { id: rootNodeId, label: '/' } : null);
  const [outputName, setOutputName] = React.useState('');
  const [picker, setPicker] = React.useState<'source' | 'destination' | null>(null);
  const [executions, setExecutions] = React.useState<PluginCommandExecution[]>([]);
  const [pending, setPending] = React.useState('');
  const [loadingSources, setLoadingSources] = React.useState(false);
  const [error, setError] = React.useState<MessageKey | CommandValidationError | null>(null);
  const { accountScope, backendScope } = pluginCommandApi.scope(libraryId).ownerScope;
  const scope = React.useMemo(() => ({ libraryId, ownerScope: { accountScope, backendScope } }), [libraryId, accountScope, backendScope]);
  const ownerKey = serializeAgentOwnerScope(scope.ownerScope);
  const generation = React.useRef(0);
  const sourceGeneration = React.useRef(0);
  const revisions = React.useRef(new Map<string, number>());
  const draftIdentity = React.useRef('');
  const handledRequest = React.useRef<string | number | null>(null);
  const refreshRef = React.useRef(onRefreshDirectory); refreshRef.current = onRefreshDirectory;
  const commands = React.useMemo(() => (catalog?.plugins ?? []).flatMap(plugin => (plugin.commands ?? []).flatMap(command => {
    const tool = plugin.agentTools?.find(item => item.id === command.toolId);
    return tool && (command.locations.includes('tool-workspace') || command.id === request?.commandId) ? [{ plugin, command, tool }] : [];
  })), [catalog, request?.commandId]);
  const selected = commands.find(item => item.command.id === commandId) ?? (commandId ? undefined : commands[0]);
  const selectedTool = selected?.tool;
  const selectedIdentity = selected ? `${selected.command.id}:${selected.plugin.fingerprint}` : '';
  const schema = React.useMemo(() => selectedTool ? commandParameterSchema(selectedTool.inputSchema) : null, [selectedTool]);
  const approved = selected && !(catalog?.safeMode && selected.plugin.source === 'local') && !catalog?.settingsRecoveryRequired && isPluginCommandAllowed(selected.plugin, selected.command);
  const active = executions.some(execution => commandIsActive(execution.status));
  const locked = Boolean(pending) || active;
  const maxSources = selected?.tool.kind === 'rename-proposal' ? 50 : 1;

  const accept = React.useCallback((execution: PluginCommandExecution, live: boolean) => {
    if (execution.libraryId !== libraryId || serializeAgentOwnerScope(execution.ownerScope) !== ownerKey || !pluginCommandApi.isCurrentScope(execution)) return;
    if ((revisions.current.get(execution.id) ?? -1) >= execution.revision) return;
    revisions.current.set(execution.id, execution.revision);
    setExecutions(current => mergeCommandProjection(current, execution));
    if (live) {
      const mutation = commandCommittedMutation(execution);
      if (mutation) {
        const current = generation.current;
        for (const id of mutation.parentIds) void Promise.resolve().then(() => refreshRef.current?.(id)).catch(() => {
          if (generation.current === current) setError('plugins.command.refreshFailed');
        });
      }
    }
  }, [libraryId, ownerKey]);

  React.useEffect(() => {
    const current = ++generation.current;
    startPluginCommandRuntime(); pluginManagementApi.start();
    const stop = pluginCommandApi.subscribe(execution => { if (generation.current === current) accept(execution, true); });
    void pluginCommandApi.list(libraryId).then(items => {
      if (generation.current !== current) return;
      const parents = new Set<number>();
      for (const item of items) {
        accept(item, false);
        if (item.libraryId !== libraryId || serializeAgentOwnerScope(item.ownerScope) !== ownerKey || !pluginCommandApi.isCurrentScope(item)) continue;
        for (const id of commandCommittedMutation(item)?.parentIds ?? []) parents.add(id);
      }
      if (parents.size) {
        // Restoring history only invalidates directories; it cannot replay old names.
        notifyLibraryNodesMutated({ ...scope.ownerScope, libraryId, affectedParentIds: [...parents] });
        for (const id of parents) void Promise.resolve().then(() => refreshRef.current?.(id)).catch(() => undefined);
      }
    }).catch(() => { if (generation.current === current) setError('plugins.command.historyFailed'); });
    return () => { generation.current += 1; sourceGeneration.current += 1; stop(); };
  }, [accept, libraryId, ownerKey, scope]);

  React.useEffect(() => {
    if (draftIdentity.current === selectedIdentity) return;
    draftIdentity.current = selectedIdentity;
    setParameters(schema ? initialCommandValue(schema) : {});
    setOutputName('');
    setError(null);
  }, [schema, selectedIdentity]);

  const chooseNodes = React.useCallback(async (nodeIds: number[], limit: number) => {
    if (!nodeIds.length || nodeIds.length > limit || new Set(nodeIds).size !== nodeIds.length) {
      setError(limit === 1 ? 'plugins.command.chooseOne' : 'plugins.command.chooseMany'); return;
    }
    const current = ++sourceGeneration.current;
    setLoadingSources(true); setError(null);
    try {
      const nodes = await Promise.all(nodeIds.map(id => fetchNodeDetailById(id)));
      if (current !== sourceGeneration.current || !pluginCommandApi.isCurrentScope(scope)) return;
      if (nodes.some(node => node.libraryId !== libraryId || node.type !== 'file')) {
        setError('plugins.command.invalidSource');
        return;
      }
      setSources(nodes.map(node => ({ id: node.id, name: node.name, ext: node.ext, parentId: node.parentId })));
      if (nodes.length === 1 && nodes[0].parentId > 0) setDestination({ id: nodes[0].parentId });
    } catch { if (current === sourceGeneration.current) setError('plugins.command.fileFailed'); }
    finally { if (current === sourceGeneration.current) setLoadingSources(false); }
  }, [libraryId, scope]);

  React.useEffect(() => {
    if (!request || handledRequest.current === request.id) return;
    handledRequest.current = request.id;
    setCommandId(request.commandId);
    void chooseNodes(request.nodeIds, 50);
  }, [request, chooseNodes]);

  const submit = async () => {
    if (!selected || !schema || !approved || locked) return;
    const current = generation.current;
    try {
      if (!sources.length || sources.length > maxSources) {
        setError(maxSources === 1 ? 'plugins.command.chooseOne' : 'plugins.command.chooseMany');
        return;
      }
      const parsed = parseCommandValue(schema, parameters) as Record<string, unknown>;
      if (selected.tool.kind === 'file-output' && (!destination || !outputName.trim())) {
        setError('plugins.command.destinationRequired');
        return;
      }
      setError(null); setPending('prepare');
      const execution = await pluginCommandApi.prepare({ libraryId, pluginId: selected.plugin.id, commandId: selected.command.id,
        nodeIds: sources.map(node => node.id), parameters: parsed,
        ...(selected.tool.kind === 'file-output' ? { destination: { parentId: destination!.id, fileName: outputName.trim() } } : {}),
      });
      if (current === generation.current) accept(execution, true);
    } catch (cause) { if (current === generation.current) setError(cause instanceof CommandValidationError ? cause : 'plugins.command.prepareFailed'); }
    finally { if (current === generation.current) setPending(value => value === 'prepare' ? '' : value); }
  };
  const act = async (execution: PluginCommandExecution, action: 'approve' | 'cancel' | 'reconcile') => {
    const current = generation.current;
    const pendingKey = `${action}:${execution.id}`;
    setError(null); setPending(pendingKey);
    try {
      const updated = await pluginCommandApi[action]({ libraryId, executionId: execution.id, expectedRevision: execution.revision });
      if (current === generation.current) accept(updated, true);
    } catch { if (current === generation.current) setError('plugins.command.actionFailed'); }
    finally { if (current === generation.current) setPending(value => value === pendingKey ? '' : value); }
  };

  const confirmPicker = (selection: LibraryNodePickerSelection) => {
    if (picker === 'destination') setDestination({ id: selection.node.id, label: selection.pathLabel });
    else setSources(current => maxSources === 1 ? [selection.node]
      : current.some(node => node.id === selection.node.id) ? current : [...current, selection.node].slice(0, maxSources));
    setPicker(null);
  };
  const treeIds = selectedNodeIds?.length ? selectedNodeIds : selectedTreeNode?.type === 'file' ? [selectedTreeNode.id] : [];
  return <>
    <WorkspaceHeader><div className="header-copy"><div className="header-title">{t('plugins.command.title')}</div>
      <div className="header-desc">{t('plugins.command.description')}</div></div></WorkspaceHeader>
    <CommandWorkspaceBody><div className="content">
      {error && <div role="alert" className="error">{error instanceof CommandValidationError ? error.format(t) : t(error)}</div>}
      {!commands.length ? <section className="command-panel"><h3>{t('plugins.command.empty')}</h3><p>{t('plugins.command.emptyHint')}</p></section> : <section className="command-panel">
        <div className="field"><label htmlFor="plugin-command-choice">{t('plugins.command.select')}</label><select id="plugin-command-choice" disabled={locked} value={selected?.command.id ?? commandId}
          onChange={event => setCommandId(event.target.value)}>
          {!selected && <option value={commandId}>{t('plugins.command.unavailable')}</option>}
          {commands.map(item => <option key={item.command.id} value={item.command.id}>{item.command.title} · {item.plugin.id}</option>)}
        </select></div>
        {selected && <>
          <div className="muted">{selected.tool.description}</div>
          {!approved && <p role="status">{t('plugins.command.permissions')}</p>}
          <div className="field"><strong>{t('plugins.command.sources', { count: sources.length, max: maxSources })}</strong>
            <div className="source-list">{sources.map(node => <div key={node.id} className="source-row"><span>{fileName(node)}</span>
              <button type="button" disabled={locked} onClick={() => setSources(current => current.filter(item => item.id !== node.id))}>{t('plugins.form.remove')}</button></div>)}</div>
            <div className="actions"><button type="button" disabled={locked || loadingSources || (maxSources > 1 && sources.length >= maxSources)} onClick={() => setPicker('source')}>{maxSources > 1 ? t('plugins.command.addFile') : t('plugins.command.selectFile')}</button>
              <button type="button" disabled={locked || loadingSources || !treeIds.length} onClick={() => void chooseNodes(treeIds, maxSources)}>{t('plugins.command.useTreeSelection')}</button></div>
            {loadingSources && <span role="status">{t('plugins.command.loadingFile')}</span>}
          </div>
          {schema && Object.keys(schema.properties ?? {}).length > 0 && <div className="field"><strong>{t('plugins.command.parameters')}</strong>
            <CommandParameterForm schema={schema} value={parameters} onChange={setParameters} disabled={locked} /></div>}
          {selected.tool.kind === 'file-output' && <div className="field"><strong>{t('plugins.command.saveNew')}</strong>
            <div className="actions"><span>{destination ? destination.label ?? t('plugins.command.sourceParent', { id: destination.id }) : t('plugins.command.noDestination')}</span><button type="button" disabled={locked} onClick={() => setPicker('destination')}>{t('plugins.command.selectFolder')}</button></div>
            <label htmlFor="plugin-command-filename">{t('plugins.command.fileName')}</label><input id="plugin-command-filename" value={outputName} maxLength={240} disabled={locked} onChange={event => setOutputName(event.target.value)} placeholder={selected.tool.output.mediaTypes.length === 1 ? t('plugins.command.exampleJson') : t('plugins.command.exampleCsvJson')} />
          </div>}
          <p className="muted">{selected.tool.kind === 'rename-proposal' ? t('plugins.command.previewRename') : selected.tool.kind === 'file-output' ? t('plugins.command.previewOutput') : t('plugins.command.previewRead')}</p>
          <div className="actions"><button type="button" className="primary" disabled={!approved || locked || loadingSources || !sources.length} onClick={() => void submit()}>{pending === 'prepare' ? t('plugins.command.preparing') : selected.tool.kind ? t('plugins.command.preparePreview') : t('plugins.command.run')}</button></div>
        </>}
      </section>}
      {executions.length > 0 && <h3>{t('plugins.command.history')}</h3>}
      {executions.map(execution => <CommandExecutionCard key={execution.id} execution={execution}
        busy={pending === `cancel:${execution.id}` || pending === `reconcile:${execution.id}` || (pending === `approve:${execution.id}` && execution.status === 'awaiting-approval')}
        onApprove={() => void act(execution, 'approve')} onCancel={() => void act(execution, 'cancel')} onReconcile={() => void act(execution, 'reconcile')} />)}
    </div></CommandWorkspaceBody>
    <LibraryNodePickerModal libraryId={libraryId} visible={picker !== null} displayMode={picker === 'destination' ? 'folders' : 'files'}
      title={picker === 'destination' ? t('plugins.command.chooseDestination') : t('plugins.command.chooseSource')} onCancel={() => setPicker(null)} onConfirm={confirmPicker} />
  </>;
}

export default function PluginCommandWorkspace(props: PluginCommandWorkspaceProps) {
  const { t } = useI18n();
  if (!pluginCommandApi.available()) return <CommandWorkspaceBody>{t('plugins.command.desktopOnly')}</CommandWorkspaceBody>;
  let key: string;
  try { key = `${serializeAgentOwnerScope(pluginCommandApi.scope(props.libraryId).ownerScope)}:${props.libraryId}`; }
  catch { return <CommandWorkspaceBody>{t('plugins.command.signIn')}</CommandWorkspaceBody>; }
  return <PluginCommandWorkspaceInner key={key} {...props} />;
}
