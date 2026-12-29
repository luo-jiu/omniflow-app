import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import type { AgentToolExecutionRequest, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentRendererToolOutcome, AgentRendererToolExecutorDependencies } from './agent-tool-executor';
import { assertAgentLibraryActionScope, executeAgentLibraryAction } from './agent-library-actions';
import { readAgentLibraryNode } from './agent-library.api';
import { executeAgentTagTool } from './agent-tag-tools';
import { executeAgentNodeConfigure } from './agent-node-configure';
import { normalizeAgentNodeConfigFields } from '@/shared/agent/agent-node-config';
import { AGENT_LIBRARY_BATCH_LIMITS, hasAgentLibraryBatchScope, isAgentLibraryBatchAction } from '@/shared/agent/agent-library-batch';
import type { AgentLibraryNode } from '@/shared/agent/agent-library-query';

const states = ['committed', 'uncommitted', 'commit_unknown', 'conflict', 'skipped', 'cancelled'] as const;

function operationName(item: unknown) {
  return item && typeof item === 'object' && 'operation' in item && typeof item.operation === 'string' ? item.operation : undefined;
}

function bounded(value: unknown): AgentToolResult { const result = value as AgentToolResult; const json = JSON.stringify(result); return json.length > 40_000 ? { ok: false, message: '批量结果超过输出限制，请缩小 actions 数量' } : result; }

export async function executeAgentLibraryBatch(request: AgentToolExecutionRequest, deps: AgentRendererToolExecutorDependencies = {}): Promise<AgentRendererToolOutcome> {
  const input = request.input;
  const t = getTranslator(getCurrentAppLanguage());
  if (!hasAgentLibraryBatchScope(input, request.appContext.libraryId) || input.libraryId === undefined) {
    const { minItems, maxItems } = AGENT_LIBRARY_BATCH_LIMITS;
    return { result: { ok: false, message: `批量操作需要 ${minItems} 至 ${maxItems} 个 actions，并且必须属于当前资料库` } };
  }
  const libraryId = input.libraryId;
  const results: Array<Record<string, unknown>> = [];
  const knownNodes = new Map<number, AgentLibraryNode>();
  for (let index = 0; index < input.actions.length; index += 1) {
    const action = input.actions[index];
    try {
      deps.signal?.throwIfAborted();
      if (!isAgentLibraryBatchAction(action)) {
        throw new Error(operationName(action) === 'tag.update' ? t('agent.fileLabel.invalid') : '不支持的批量操作');
      }
      const { operation: toolName, ...actionInput } = action;
      const childInput: Record<string, unknown> = { ...actionInput, libraryId };
      if (toolName === 'tag.update') {
        const nodeId = action.nodeId;
        assertAgentLibraryActionScope(request, deps);
        const node = await (deps.readLibraryNode || readAgentLibraryNode)(libraryId, nodeId);
        assertAgentLibraryActionScope(request, deps);
        if (node.libraryId !== libraryId || node.id !== nodeId) throw new Error('节点不属于当前资料库');
        childInput.target = node;
      }
      const child: AgentToolExecutionRequest = { ...request, toolName, input: childInput };
      // Child commits are folded into one authoritative batch receipt. Otherwise
      // the renderer broker may expose the first child receipt as the whole batch.
      const { beforeCommit } = deps;
      const childDependencies = {
        ...deps, onCommitted: undefined, beforeCommit: beforeCommit ? () => beforeCommit(index) : undefined,
      };
      const outcome = toolName === 'tag.update' ? await executeAgentTagTool(child, childDependencies)
        : toolName === 'node.configure' ? await executeAgentNodeConfigure(child, childDependencies) : await executeAgentLibraryAction(child, childDependencies);
      for (const node of outcome.perception?.knownNodes || []) knownNodes.set(node.id, node);
      const data = outcome.result.data as Record<string, unknown> | undefined;
      const state = outcome.result.ok ? 'committed' : data?.mutationCommitState === 'commit_unknown' ? 'commit_unknown' : /冲突|已存在/.test(outcome.result.message || '') ? 'conflict' : data?.mutationCommitState === 'uncommitted' ? 'uncommitted' : 'skipped';
      results.push({ index, operationId: request.executionId, operation: toolName, status: state, ...(data?.affectedParentIds ? { affectedParentIds: data.affectedParentIds } : {}), ...(data?.nodeId ? { nodeId: data.nodeId } : {}),
        ...(toolName === 'node.configure' ? { requestedConfig: data?.requestedConfig, currentConfig: normalizeAgentNodeConfigFields(data?.node), configVerification: data?.configVerification } : {}), message: outcome.result.message?.slice(0, 300) });
    } catch (error) {
      const cancelled = deps.signal?.aborted || (error instanceof Error && error.name === 'AbortError');
      results.push({ index, operation: operationName(action), status: cancelled ? 'cancelled' : 'uncommitted', message: cancelled ? '批量操作已取消，之前已提交项保留' : error instanceof Error ? error.message : '操作失败' });
      if (cancelled) for (let rest = index + 1; rest < input.actions.length; rest += 1) results.push({ index: rest, operation: operationName(input.actions[rest]), status: 'cancelled', message: '未开始执行' });
      if (cancelled) break;
    }
  }
  const counts = Object.fromEntries(states.map(state => [state, results.filter(item => item.status === state).length]));
  const hasCommitted = results.some(item => item.status === 'committed');
  // A restored batch containing only rejected operations must not report a successful write.
  const message = t('agent.batch.receipt', { total: results.length, committed: counts.committed, unknown: counts.commit_unknown });
  const result = bounded({ ok: hasCommitted, message, data: {
    mutationCommitState: hasCommitted ? 'committed' : results.some(item => item.status === 'commit_unknown') ? 'commit_unknown' : 'uncommitted', operationId: request.executionId,
    affectedParentIds: [...new Set(results.filter(item => item.status === 'committed').flatMap(item => Array.isArray(item.affectedParentIds) ? item.affectedParentIds as number[] : []))],
    revision: request.appContext.libraryId, results, counts,
  } });
  if (hasCommitted) await deps.onCommitted?.(result);
  return { committed: hasCommitted, result, ...(knownNodes.size ? { perception: { knownNodes: [...knownNodes.values()], selectedNodes: [], collectedAt: new Date().toISOString() } } : {}) };
}
