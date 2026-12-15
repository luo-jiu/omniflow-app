import React from 'react';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { IconFolder, IconTerminal } from '@douyinfe/semi-icons';
import { Monitor } from 'lucide-react';
import styled from 'styled-components';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';

import {
  LibraryNodePickerModal,
  type LibraryNodePickerSelection,
} from '@/features/file-explorer';
import { AGENT_AUDIO_OUTPUT_FORMATS, isAgentAudioOutputFormat } from '@/shared/agent/agent.types';
import type {
  AgentMediaExtractAudioOutputFormat,
  AgentMediaExtractAudioPreparedActionPublicV1,
  AgentPreparedActionPublic,
  AgentPluginRenamePreparedActionPublicV1,
  AgentShellPreparedActionPublicV1,
  AgentToolApprovalSnapshot,
} from '@/shared/agent/agent.types';
import { normalizeAgentPreparedActionPublic } from '@/shared/agent/agent-prepared-action';
import { formatAgentShellCommandForDisplay } from '../agent-shell-command-display';
import { formatComputerInputShortcut } from '../agent-computer-input-display';
import { getListFormatter, type AppLocale, type Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { readFileOutputApprovalDetail } from '../agent-approval-details';

type ComputerPreparedAction = Extract<AgentPreparedActionPublic, {
  kind: 'computer.observe' | 'computer.click' | 'computer.setText' | 'computer.scroll' | 'computer.input' | 'computer.menu';
}>;

type ComputerGrantId = 'pressElement' | 'enterText' | 'scrollElement'
  | `input.${Extract<ComputerPreparedAction, { kind: 'computer.input' }>['operation']}`
  | `menu.${Extract<ComputerPreparedAction, { kind: 'computer.menu' }>['operation']}`;

function computerApprovalDisplay(action: ComputerPreparedAction, locale: AppLocale, t: Translate): {
  title: string;
  description: string;
  details: Array<{ label: string; value: string }>;
} {
  const grantLabel = (operation: ComputerGrantId) => t(`agent.computerApproval.grant.${operation}`);
  if (action.kind === 'computer.menu') {
    const operation = grantLabel(`menu.${action.operation}`);
    return {
      title: t('agent.computerApproval.menuTitle', { operation }),
      description: t('agent.computerApproval.menuDescription'),
      details: [{ label: t('agent.computerApproval.application'), value: action.applicationLabel },
        { label: t('agent.computerApproval.window'), value: action.windowLabel },
        { label: t('agent.computerApproval.menuItem'), value: action.elementLabel },
        { label: t('agent.computerApproval.operation'), value: operation }],
    };
  }
  if (action.kind === 'computer.input') {
    const operation = grantLabel(`input.${action.operation}`);
    const details = [{ label: t('agent.computerApproval.application'), value: action.applicationLabel },
      { label: t('agent.computerApproval.window'), value: action.windowLabel },
      { label: t('agent.computerApproval.operation'), value: operation }];
    if (action.operation === 'shortcut') details.push({ label: t('agent.computerApproval.keys'), value: formatComputerInputShortcut(action.shortcut, t) });
    else if (action.operation === 'typeText') details.push({ label: t('agent.computerApproval.textSummary'),
      value: t('agent.computerApproval.textSize', { characters: action.textLength, bytes: action.textBytes }) });
    else {
      details.push({ label: t(action.operation === 'drag' ? 'agent.computerApproval.startPoint' : 'agent.computerApproval.point'),
        value: t('agent.computerApproval.coordinates', { x: action.point.x, y: action.point.y }) });
      if (action.operation === 'drag') details.push({ label: t('agent.computerApproval.endPoint'),
        value: t('agent.computerApproval.coordinates', { x: action.endPoint.x, y: action.endPoint.y }) },
        { label: t('agent.computerApproval.duration'), value: t('agent.computerApproval.milliseconds', { duration: action.durationMs }) });
      if (action.operation === 'scroll') details.push({ label: t('agent.computerApproval.scrollPixels'),
        value: t('agent.computerApproval.coordinates', { x: action.deltaX, y: action.deltaY }) });
    }
    return { title: t('agent.computerApproval.inputTitle', { operation }), description: t('agent.computerApproval.inputDescription'), details };
  }
  if (action.kind === 'computer.setText' || action.kind === 'computer.scroll') {
    const details = [
      { label: t('agent.computerApproval.application'), value: action.applicationLabel },
      { label: t('agent.computerApproval.window'), value: action.windowLabel },
    ];
    if (action.kind === 'computer.setText') {
      details.push({ label: t('agent.computerApproval.mode'), value: t(`agent.computerApproval.mode.${action.mode}`) },
        { label: t('agent.computerApproval.length'), value: t('agent.computerApproval.textLength', { characters: action.textLength, bytes: action.textBytes }) });
    } else {
      details.push({ label: t('agent.computerApproval.direction'), value: t(`agent.computerApproval.direction.${action.direction}`) },
        { label: t('agent.computerApproval.amount'), value: t(`agent.computerApproval.amount.${action.unit}`) });
    }
    return {
      title: t(action.kind === 'computer.setText' ? 'agent.computerApproval.textTitle' : 'agent.computerApproval.scrollTitle'),
      description: t('agent.computerApproval.elementDescription'),
      details,
    };
  }
  if (action.version === 1) return {
    title: t('agent.computerApproval.screenTitle'),
    description: t('agent.computerApproval.screenDescription'),
    details: [{ label: t('agent.computerApproval.screen'), value: action.displayLabel }],
  };
  const operations = action.kind === 'computer.observe' ? action.operations : undefined;
  const allowed: ComputerGrantId[] = operations ? [
    ...(operations.includes('press') ? ['pressElement' as const] : []),
    ...(operations.includes('replaceText') || operations.includes('insertText') ? ['enterText' as const] : []),
    ...(operations.some(operation => operation.startsWith('scroll')) ? ['scrollElement' as const] : []),
  ] : ['pressElement'];
  const inputOperations = action.kind === 'computer.observe' ? action.inputOperations : undefined;
  if (inputOperations) allowed.push(...inputOperations.map(operation => `input.${operation}` as const));
  const menuOperations = action.kind === 'computer.observe' ? action.menuOperations : undefined;
  if (menuOperations) allowed.push(...menuOperations.map(operation => `menu.${operation}` as const));
  const labels = allowed.map(grantLabel);
  const grantList = locale === 'zh-CN' ? labels.join('、') : getListFormatter(locale).format(labels);
  return {
    title: t(allowed.length === 1 && allowed[0] === 'pressElement' ? 'agent.computerApproval.shareClick' : 'agent.computerApproval.shareControl'),
    description: t('agent.computerApproval.shareDescription', { operations: grantList, menu: menuOperations ? 'yes' : 'no', input: inputOperations ? 'yes' : 'no' }),
    details: [
      { label: t('agent.computerApproval.application'), value: action.applicationLabel },
      { label: t('agent.computerApproval.window'), value: action.windowLabel },
      ...(operations || inputOperations || menuOperations ? [{ label: t('agent.computerApproval.allowed'), value: grantList }] : []),
    ],
  };
}

const ConfirmationCard = styled.article`
  width: min(620px, 100%);
  align-self: flex-start;
  padding: 4px 3px 8px;
  border: 0;
  border-radius: 0;
  background: transparent;

  .agent-confirmation-heading {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .agent-confirmation-icon {
    width: 20px;
    height: 20px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--semi-color-warning);
  }

  h3 {
    margin: 0;
    font-size: 14px;
    line-height: 1.35;
  }

  p {
    margin: 8px 0 0;
    color: var(--app-text-muted);
    font-size: 13px;
    line-height: 1.55;
  }

  dl {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    gap: 6px 12px;
    margin: 12px 0 0;
    font-size: 13px;
  }

  dt {
    color: var(--app-text-muted);
  }

  dd {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
  }

  .agent-confirmation-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 14px;
  }

  button {
    min-width: 68px;
    height: 32px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--app-radius-medium);
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }

  button:disabled {
    cursor: default;
    opacity: 0.55;
  }

  .agent-confirmation-cancel {
    background: var(--semi-color-fill-1);
    color: var(--app-text);
  }

  .agent-confirmation-allow {
    background: var(--semi-color-primary);
    color: var(--app-accent-foreground);
  }

  .agent-confirmation-editor {
    display: grid;
    gap: 10px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid color-mix(in srgb, var(--semi-color-warning) 25%, var(--app-border));
  }

  .agent-confirmation-shell {
    display: grid;
    gap: 10px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid color-mix(in srgb, var(--semi-color-warning) 25%, var(--app-border));
  }

  .agent-confirmation-shell-command {
    ${workspaceScrollbarStyles}
    max-height: 240px;
    margin: 0;
    padding: 10px 12px;
    overflow: auto;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-small);
    background: var(--semi-color-fill-0);
    color: var(--app-text);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 13px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    direction: ltr;
    unicode-bidi: isolate;
  }

  .agent-confirmation-rename-changes {
    max-height: 280px;
    margin-top: 12px;
    padding: 0 10px 10px;
    overflow: auto;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-small);
    background: var(--semi-color-fill-0);
    color: var(--app-text);
    line-height: 1.5;
    ${workspaceScrollbarStyles}
  }

  .agent-confirmation-destination {
    width: fit-content;
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--app-radius-medium);
    background: var(--semi-color-fill-1);
  }

  .agent-confirmation-destination button {
    min-width: 72px;
    height: 28px;
    padding: 0 10px;
    border-radius: calc(var(--app-radius-medium) - 2px);
    background: transparent;
    color: var(--app-text-muted);
  }

  .agent-confirmation-destination button[data-active='true'] {
    background: var(--app-bg-elevated);
    color: var(--app-text);
  }

  .agent-confirmation-field {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    font-size: 13px;
  }

  .agent-confirmation-field > span:first-child {
    color: var(--app-text-muted);
  }

  .agent-confirmation-field input,
  .agent-confirmation-field select,
  .agent-confirmation-target {
    width: 100%;
    min-width: 0;
    height: 32px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-small);
    background: var(--app-bg-elevated);
    color: var(--app-text);
    font: inherit;
    font-size: 13px;
  }

  .agent-confirmation-field input,
  .agent-confirmation-field select {
    padding: 0 9px;
  }

  .agent-confirmation-target {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding: 0 9px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .agent-confirmation-fallback {
    min-height: 28px;
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: 80px;
    color: var(--app-text-muted);
    font-size: 13px;
  }

  .agent-confirmation-fallback input {
    width: 15px;
    height: 15px;
    margin: 0;
  }
`;

interface AgentConfirmationCardProps {
  approval: AgentToolApprovalSnapshot;
  busy: boolean;
  libraryId: number;
  onResolve: (approved: boolean, preparedAction?: AgentPreparedActionPublic) => void;
}

interface LibraryTargetDraft {
  parentId?: number;
  targetLabel: string;
}

interface PreparedActionDraft {
  action: AgentMediaExtractAudioPreparedActionPublicV1;
  preparedActionId: string;
}

function normalizeMediaPreparedAction(
  action: AgentPreparedActionPublic | undefined,
): AgentMediaExtractAudioPreparedActionPublicV1 | undefined {
  if (!action) return undefined;
  try {
    const normalized = normalizeAgentPreparedActionPublic(action);
    return normalized.kind === 'media.extractAudio' && normalized.version === 1
      ? normalized
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizeShellPreparedAction(
  action: AgentPreparedActionPublic | undefined,
): AgentShellPreparedActionPublicV1 | undefined {
  if (!action) return undefined;
  try {
    const normalized = normalizeAgentPreparedActionPublic(action);
    return normalized.kind === 'shell.run' && normalized.version === 1
      ? normalized
      : undefined;
  } catch {
    return undefined;
  }
}

function isFileBridgePreparedAction(
  action: AgentPreparedActionPublic | undefined,
): boolean {
  if (!action) return false;
  try {
    const normalized = normalizeAgentPreparedActionPublic(action);
    return (
      normalized.kind === 'file.stage'
      || normalized.kind === 'file.publish'
      || normalized.kind === 'file.upload'
    )
      && normalized.version === 1;
  } catch {
    return false;
  }
}

function normalizeRenamePreparedAction(action: AgentPreparedActionPublic | undefined, libraryId: number, toolName: string): AgentPluginRenamePreparedActionPublicV1 | undefined {
  if (!action) return undefined;
  try {
    const normalized = normalizeAgentPreparedActionPublic(action);
    return normalized.kind === 'plugin.rename' && normalized.libraryId === libraryId
      && toolName.length <= 128 && /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/u.test(toolName)
      && toolName.startsWith(`${normalized.pluginId}.`) ? normalized : undefined;
  } catch { return undefined; }
}

function replaceOutputExtension(fileName: string, format: AgentMediaExtractAudioOutputFormat): string {
  const normalized = String(fileName || '').trim();
  if (!normalized) return `extracted-audio.${format}`;
  const dot = normalized.lastIndexOf('.');
  const stem = dot >= 0 && isAgentAudioOutputFormat(normalized.slice(dot + 1).toLowerCase())
    ? normalized.slice(0, dot)
    : normalized;
  return `${stem}.${format}`;
}

export default function AgentConfirmationCard({
  approval,
  busy,
  libraryId,
  onResolve,
}: AgentConfirmationCardProps) {
  const { locale, t } = useI18n();
  const workspaceActive = React.useContext(WorkspaceVisibilityContext);
  const preparation = approval.preparation;
  const preparedActionId = preparation?.preparedActionId;
  const initialAction = React.useMemo(
    () => normalizeMediaPreparedAction(preparation?.action),
    [preparation?.action],
  );
  const shellAction = React.useMemo(
    () => normalizeShellPreparedAction(preparation?.action),
    [preparation?.action],
  );
  const fileBridgeAction = React.useMemo(
    () => isFileBridgePreparedAction(preparation?.action),
    [preparation?.action],
  );
  const renameAction = React.useMemo(
    () => normalizeRenamePreparedAction(preparation?.action, libraryId, approval.call.name),
    [preparation?.action, libraryId, approval.call.name],
  );
  const fileOutputAction = React.useMemo(() => {
    try {
      const action = normalizeAgentPreparedActionPublic(preparation?.action);
      return action.kind === 'plugin.file-output' && action.libraryId === libraryId
        && approval.call.name.startsWith(`${action.pluginId}.`) ? action : undefined;
    } catch { return undefined; }
  }, [preparation?.action, libraryId, approval.call.name]);
  const sourceFile = fileOutputAction ? readFileOutputApprovalDetail(approval.preview, 'source-file') : undefined;
  const targetFolder = fileOutputAction ? readFileOutputApprovalDetail(approval.preview, 'target-folder') : undefined;
  const computerAction = React.useMemo(() => {
    try {
      const action = normalizeAgentPreparedActionPublic(preparation?.action);
      return (action.kind === 'computer.observe' || action.kind === 'computer.click'
        || action.kind === 'computer.setText' || action.kind === 'computer.scroll' || action.kind === 'computer.input' || action.kind === 'computer.menu')
        && action.libraryId === libraryId && action.kind === approval.call.name ? action : undefined;
    } catch { return undefined; }
  }, [preparation?.action, libraryId, approval.call.name]);
  const computerDisplay = computerAction ? computerApprovalDisplay(computerAction, locale, t) : undefined;
  const [preparedActionDraft, setPreparedActionDraft] = React.useState<PreparedActionDraft | undefined>(
    () => initialAction && preparedActionId
      ? { action: initialAction, preparedActionId }
      : undefined,
  );
  const [pickerVisible, setPickerVisible] = React.useState(false);
  const preparedAction = preparedActionDraft && preparedActionDraft.preparedActionId === preparedActionId
    ? preparedActionDraft.action
    : initialAction;
  const expectsComputerAction = approval.call.name === 'computer.observe' || approval.call.name === 'computer.click'
    || approval.call.name === 'computer.setText' || approval.call.name === 'computer.scroll' || approval.call.name === 'computer.input' || approval.call.name === 'computer.menu';
  const unsupportedPreparation = Boolean(
    expectsComputerAction ? !computerAction
      : preparation && !initialAction && !shellAction && !fileBridgeAction && !renameAction && !fileOutputAction && !computerAction,
  );
  const needsLibraryFolder = preparedAction?.destination === 'library'
    && !(Number.isSafeInteger(preparedAction.parentId) && Number(preparedAction.parentId) > 0);
  const libraryTargetLabel = needsLibraryFolder ? t('agent.approval.audio.chooseLibraryFolder') : preparedAction?.targetLabel;
  const libraryTargetRef = React.useRef<LibraryTargetDraft>({ targetLabel: '' });

  React.useEffect(() => {
    setPreparedActionDraft(initialAction && preparedActionId
      ? { action: initialAction, preparedActionId }
      : undefined);
    setPickerVisible(false);
    libraryTargetRef.current = initialAction?.destination === 'library'
      ? { parentId: initialAction.parentId, targetLabel: initialAction.targetLabel }
      : { targetLabel: '' };
  }, [initialAction, preparedActionId]);

  const updatePreparedAction = React.useCallback((
    update: (
      current: AgentMediaExtractAudioPreparedActionPublicV1,
    ) => AgentMediaExtractAudioPreparedActionPublicV1,
  ) => {
    if (!preparedActionId) return;
    setPreparedActionDraft((current) => {
      const currentAction = current?.preparedActionId === preparedActionId
        ? current.action
        : initialAction;
      return currentAction
        ? { action: update(currentAction), preparedActionId }
        : current;
    });
  }, [initialAction, preparedActionId]);

  const updateDestination = React.useCallback((destination: 'library' | 'local') => {
    updatePreparedAction((current) => {
      if (current.destination === destination) return current;
      if (destination === 'library') {
        return {
          ...current,
          destination,
          fallbackPolicy: 'prompt_local',
          parentId: libraryTargetRef.current.parentId,
          targetLabel: libraryTargetRef.current.targetLabel,
        };
      }
      if (current.destination === 'library') {
        libraryTargetRef.current = {
          parentId: current.parentId,
          targetLabel: current.targetLabel,
        };
      }
      const localAction = { ...current };
      delete localAction.parentId;
      return {
        ...localAction,
        destination,
        fallbackPolicy: 'none',
        // Keep the protocol label identical to the prepared action in main across locale changes.
        targetLabel: '本机（执行时选择位置）',
      };
    });
  }, [updatePreparedAction]);

  const handleDirectorySelected = React.useCallback((selection: LibraryNodePickerSelection) => {
    libraryTargetRef.current = {
      parentId: selection.node.id,
      targetLabel: selection.pathLabel,
    };
    updatePreparedAction(current => ({
      ...current,
      parentId: selection.node.id,
      targetLabel: selection.pathLabel,
    }));
    setPickerVisible(false);
  }, [updatePreparedAction]);

  return (
    <>
      <ConfirmationCard>
        <div className="agent-confirmation-heading">
          <span className="agent-confirmation-icon">
            {computerAction
              ? <Monitor aria-hidden="true" size={16} strokeWidth={1.25} />
              : shellAction
              ? <IconTerminal aria-hidden="true" />
              : <IconFolder aria-hidden="true" />}
          </span>
          <h3>{computerDisplay?.title ?? (fileOutputAction ? t('agent.approval.output.title') : approval.preview.title)}</h3>
        </div>
        <p>{computerDisplay?.description ?? (fileOutputAction ? t('agent.approval.output.description') : approval.preview.description)}</p>
        {unsupportedPreparation ? (
          <p role="alert">{t('agent.approval.unsupported')}</p>
        ) : computerDisplay ? (
          <dl>{computerDisplay.details.map(detail => <React.Fragment key={detail.label}>
            <dt>{detail.label}</dt><dd>{detail.value}</dd>
          </React.Fragment>)}</dl>
        ) : shellAction ? (
          <div className="agent-confirmation-shell">
            <pre className="agent-confirmation-shell-command">
              {formatAgentShellCommandForDisplay(shellAction.command)}
            </pre>
            <dl>
              <dt>Provider</dt>
              <dd>{shellAction.provider.id} ({shellAction.provider.version})</dd>
              <dt>工作目录</dt>
              <dd>{shellAction.cwd.path}</dd>
              <dt>风险</dt>
              <dd>{shellAction.assessment.risk}</dd>
              <dt>超时</dt>
              <dd>{shellAction.timeoutMs} ms</dd>
              {shellAction.environment.map(entry => (
                <React.Fragment key={entry.name}>
                  <dt>{entry.name}</dt>
                  <dd>{entry.value}</dd>
                </React.Fragment>
              ))}
            </dl>
          </div>
        ) : fileOutputAction ? (
          <div className="agent-confirmation-shell"><dl>
            <dt>{t('agent.approval.plugin')}</dt><dd>{fileOutputAction.pluginId}@{fileOutputAction.pluginVersion}</dd>
            {sourceFile ? <>
              <dt>{t('agent.approval.output.sourceFile')}</dt><dd>{sourceFile}</dd>
            </> : null}
            <dt>{t('agent.approval.output.newFile')}</dt><dd>{fileOutputAction.fileName}</dd>
            <dt>{t('agent.approval.output.targetFolder')}</dt><dd>{targetFolder ?? `#${fileOutputAction.parentId}`}</dd>
            <dt>{t('agent.approval.output.storageProvider')}</dt><dd>{fileOutputAction.providerId}</dd>
            <dt>{t('agent.approval.output.format')}</dt><dd>{fileOutputAction.mediaType}</dd>
            <dt>{t('agent.approval.output.size')}</dt><dd>{t('agent.approval.output.bytes', { size: fileOutputAction.sizeBytes })}</dd>
            <dt>{t('agent.approval.output.digest')}</dt><dd>{fileOutputAction.sha256}</dd>
            <dt>{t('agent.approval.output.saveMode')}</dt><dd>{t('agent.approval.output.createOnly')}</dd>
          </dl></div>
        ) : renameAction ? (
          <div className="agent-confirmation-shell">
            <dl>
            <dt>{t('agent.approval.plugin')}</dt><dd>{renameAction.pluginId}@{renameAction.pluginVersion}</dd>
              <dt>版本指纹</dt><dd>{renameAction.packageFingerprint}</dd>
              <dt>文件数量</dt><dd>{renameAction.items.length}</dd>
            </dl>
            <div className="agent-confirmation-rename-changes" role="region" aria-label="完整重命名预览" tabIndex={0}>
              <dl>
                {renameAction.items.map((item, index) => (
                  <React.Fragment key={item.nodeId}>
                    <dt>{index + 1}</dt>
                    <dd><bdi>{item.oldName}</bdi>{' → '}<bdi>{item.newName}</bdi></dd>
                  </React.Fragment>
                ))}
              </dl>
            </div>
          </div>
        ) : preparedAction ? (
          <div className="agent-confirmation-editor">
            <div className="agent-confirmation-destination" role="group" aria-label={t('agent.approval.audio.saveLocation')}>
              <button
                data-active={preparedAction.destination === 'library'}
                disabled={busy}
                onClick={() => updateDestination('library')}
                type="button"
              >
                {t('agent.approval.audio.library')}
              </button>
              <button
                data-active={preparedAction.destination === 'local'}
                disabled={busy}
                onClick={() => updateDestination('local')}
                type="button"
              >
                {t('agent.approval.audio.local')}
              </button>
            </div>
            <label className="agent-confirmation-field">
              <span>{t('agent.approval.audio.fileName')}</span>
              <input
                disabled={busy}
                onChange={event => updatePreparedAction(current => ({
                  ...current,
                  outputFileName: event.target.value,
                }))}
                value={preparedAction.outputFileName}
              />
            </label>
            <label className="agent-confirmation-field">
              <span>{t('agent.approval.audio.format')}</span>
              <select
                disabled={busy}
                onChange={(event) => {
                  const outputFormat = event.target.value;
                  if (!isAgentAudioOutputFormat(outputFormat)) return;
                  updatePreparedAction(current => ({
                    ...current,
                    outputFileName: replaceOutputExtension(current.outputFileName, outputFormat),
                    outputFormat,
                  }));
                }}
                value={preparedAction.outputFormat}
              >
                {AGENT_AUDIO_OUTPUT_FORMATS.map(format => (
                  <option key={format} value={format}>{format.toUpperCase()}</option>
                ))}
              </select>
            </label>
            <div className="agent-confirmation-field">
              <span>{t('agent.approval.audio.saveTo')}</span>
              {preparedAction.destination === 'library' ? (
                <button
                  className="agent-confirmation-target"
                  disabled={busy}
                  onClick={() => setPickerVisible(true)}
                  title={libraryTargetLabel}
                  type="button"
                >
                  {libraryTargetLabel}
                </button>
              ) : (
                <span className="agent-confirmation-target" title={t('agent.approval.audio.chooseLocalLater')}>
                  {t('agent.approval.audio.chooseLocalLater')}
                </span>
              )}
            </div>
            {preparedAction.destination === 'library' ? (
              <label className="agent-confirmation-fallback">
                <input
                  checked={preparedAction.fallbackPolicy === 'prompt_local'}
                  disabled={busy}
                  onChange={event => updatePreparedAction(current => ({
                    ...current,
                    fallbackPolicy: event.target.checked ? 'prompt_local' : 'none',
                  }))}
                  type="checkbox"
                />
                {t('agent.approval.audio.promptLocal')}
              </label>
            ) : null}
          </div>
        ) : approval.preview.details?.length ? (
          <dl>
            {approval.preview.details.map(detail => (
              <React.Fragment key={`${detail.label}:${detail.value}`}>
                <dt>{detail.label}</dt>
                <dd>{detail.value}</dd>
              </React.Fragment>
            ))}
          </dl>
        ) : null}
        <div className="agent-confirmation-actions">
          <button
            className="agent-confirmation-cancel"
            disabled={busy}
            onClick={() => onResolve(false)}
            type="button"
          >
            {t('agent.approval.cancel')}
          </button>
          <button
            className="agent-confirmation-allow"
            disabled={busy || unsupportedPreparation || Boolean(initialAction && !preparedAction) || needsLibraryFolder}
            onClick={() => onResolve(true, computerAction ?? fileOutputAction ?? renameAction ?? (shellAction ? undefined : preparedAction))}
            type="button"
          >
            {busy ? t('agent.approval.processing') : t('agent.approval.allow')}
          </button>
        </div>
      </ConfirmationCard>
      {preparedAction ? (
        <LibraryNodePickerModal
          displayMode="folders"
          libraryId={libraryId}
          onCancel={() => setPickerVisible(false)}
          onConfirm={handleDirectorySelected}
          title={t('agent.approval.audio.pickerTitle')}
          visible={workspaceActive && pickerVisible}
        />
      ) : null}
    </>
  );
}
