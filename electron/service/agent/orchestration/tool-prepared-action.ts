import crypto from 'node:crypto';
import type { AgentActionPreview, AgentPreparedActionPublic, AgentToolRisk } from '@/shared/agent/agent.types';
import { normalizeAgentPreparedActionPublic } from '../../../../src/shared/agent/agent-prepared-action';
import { resolveAgentRunPermissionDecision } from '../agent-permission-gate';
import { sanitizeAgentSensitiveText } from '../agent-sensitive-data';
import { projectAgentComputerTextPreview } from '../agent-tool-audit';
import type { AgentToolDispatchContext, AgentToolExecutionContext, AgentToolMainPreparedCapability, AgentToolMainPreparationIdentity, AgentToolMainPreparationResult, AgentToolPreparationResult, AgentToolSnapshot } from '../agent-tool-registry';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import type { AgentPreparedRuntime } from './contracts';
import { hashToolInput } from './run-helpers';

export function normalizeActionPreview(preview: AgentActionPreview): AgentActionPreview {
  const sanitize = (value: unknown, maximum: number): string => (
    sanitizeAgentSensitiveText(String(value || '').slice(0, maximum)).trim()
  );
  const details = Array.isArray(preview.details)
    ? preview.details.slice(0, 20).map(detail => ({
        ...(detail?.kind === 'source-file' || detail?.kind === 'target-folder' ? { kind: detail.kind } : {}),
        label: sanitize(detail?.label, 160) || '详情',
        value: sanitize(detail?.value, 500) || '[REDACTED]',
      }))
    : undefined;
  return {
    description: sanitize(preview.description, 1_000) || '请确认是否执行此操作',
    ...(details?.length ? { details } : {}),
    risk: preview.risk,
    title: sanitize(preview.title, 200) || '确认 Agent 操作',
  };
}

interface CreatePreparedRuntimeOptions {
  computerText?: boolean;
  pluginOperation?: 'rename' | 'file-output';
  permissionMode?: AgentRunCapabilitySnapshot['shellPermissionMode'];
  permissionTool?: AgentToolSnapshot;
  identity?: AgentToolMainPreparationIdentity;
  preparedActionId?: string;
  sealMain?: (input: {
    approvalSemantics: unknown;
    binding: AgentToolMainPreparationResult['binding'];
    identity: AgentToolMainPreparationIdentity;
    publicAction: AgentPreparedActionPublic;
    snapshotMaterial?: unknown;
  }) => {
    capability: AgentToolMainPreparedCapability;
    identity: AgentToolMainPreparationIdentity;
    publicAction: AgentPreparedActionPublic;
    snapshotHash: string;
    stabilityHash: string;
  };
}

export function createPreparedRuntime(
  result: AgentToolMainPreparationResult | AgentToolPreparationResult,
  expectedToolName: string,
  expectedRisk: AgentToolRisk,
  preparedRisk: 'dynamic' | undefined,
  preparationMode: AgentPreparedRuntime['preparationMode'],
  options: CreatePreparedRuntimeOptions = {},
): AgentPreparedRuntime {
  if (result.decision.behavior !== 'ask' && result.decision.behavior !== 'allow') {
    throw new Error(result.decision.message || 'Agent Tool prepare 已拒绝执行动作');
  }
  const effectiveRisk = result.decision.risk;
  if (
    !['read', 'write', 'destructive', 'external'].includes(effectiveRisk)
    || (preparedRisk !== 'dynamic' && effectiveRisk !== expectedRisk)
    || (result.decision.behavior === 'ask' && result.decision.preview.risk !== effectiveRisk)
  ) {
    throw new Error('Agent Tool prepare 风险等级与注册定义不匹配');
  }
  let action = Object.freeze(normalizeAgentPreparedActionPublic(result.publicAction));
  if (action.kind !== expectedToolName && !(options.pluginOperation === 'rename' && action.kind === 'plugin.rename')
    && !(options.pluginOperation === 'file-output' && action.kind === 'plugin.file-output')) {
    throw new Error('Agent prepared action 与 Tool 不匹配');
  }
  if (
    preparedRisk === 'dynamic'
    && (!('assessment' in action) || action.assessment.risk !== effectiveRisk)
  ) {
    throw new Error('Agent Tool dynamic prepared risk 与公开动作不匹配');
  }
  const preview = Object.freeze(normalizeActionPreview(
    options.computerText && (action.kind === 'computer.setText' || action.kind === 'computer.input' && action.operation === 'typeText')
      ? projectAgentComputerTextPreview(action)
    : result.decision.behavior === 'ask'
      ? result.decision.preview
      : {
          description: '执行已经准备完成',
          risk: result.decision.risk,
          title: '执行操作',
        },
  ));
  const approvalSemantics = Object.freeze({
    action,
    behavior: resolveAgentRunPermissionDecision(expectedToolName, result.decision, options.permissionMode, action, options.permissionTool).behavior,
    preview,
    risk: result.decision.risk,
  });
  const approvalSemanticsHash = hashToolInput(approvalSemantics);
  let preparedActionId: string;
  let snapshotHash: string;
  let stabilityHash: string;
  let mainPreparationCapability: AgentToolMainPreparedCapability | undefined;
  let mainPreparationIdentity: AgentToolMainPreparationIdentity | undefined;
  let preparedValue: unknown;
  if (preparationMode === 'main') {
    if (!options.identity || !options.sealMain) {
      throw new Error('Agent main Tool 缺少 preparation issuer');
    }
    const sealed = options.sealMain({
      approvalSemantics,
      binding: (result as AgentToolMainPreparationResult).binding,
      identity: options.identity,
      publicAction: action,
      snapshotMaterial: result.snapshotMaterial,
    });
    action = sealed.publicAction;
    preparedActionId = sealed.identity.preparedActionId;
    snapshotHash = sealed.snapshotHash;
    stabilityHash = sealed.stabilityHash;
    mainPreparationCapability = sealed.capability;
    mainPreparationIdentity = sealed.identity;
  } else {
    preparedValue = (result as AgentToolPreparationResult).executionInput;
    preparedActionId = String(options.preparedActionId || '').trim() || crypto.randomUUID();
    snapshotHash = hashToolInput({
      action,
      snapshotMaterial: result.snapshotMaterial ?? null,
    });
    stabilityHash = snapshotHash;
  }
  const executionInput = preparationMode === 'renderer'
    && preparedValue
    && typeof preparedValue === 'object'
    && !Array.isArray(preparedValue)
    ? { ...(preparedValue as Record<string, unknown>), preparedActionId, snapshotHash }
    : preparedValue;
  return {
    action,
    approvalSemanticsHash,
    executionInput,
    ...(mainPreparationCapability ? { mainPreparationCapability } : {}),
    ...(mainPreparationIdentity ? { mainPreparationIdentity } : {}),
    permissionBehavior: approvalSemantics.behavior as 'allow' | 'ask',
    preparationMode,
    preparedActionId,
    preview,
    snapshotHash,
    stabilityHash,
  };
}

export function withMainPreparedExecution(
  context: AgentToolExecutionContext,
  prepared: AgentPreparedRuntime | undefined,
): AgentToolDispatchContext {
  if (
    !prepared
    || prepared.preparationMode !== 'main'
    || !prepared.mainPreparationCapability
    || !prepared.mainPreparationIdentity
  ) {
    throw new Error('Agent main Tool 缺少已冻结的 prepare 结果');
  }
  return {
    ...context,
    mainPreparationCapability: prepared.mainPreparationCapability,
    mainPreparationIdentity: prepared.mainPreparationIdentity,
  };
}
