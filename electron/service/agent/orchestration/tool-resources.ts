import crypto from 'node:crypto';
import { getAgentAttachmentStore } from '../agent-attachment-runtime';
import { isBuiltinComputerHidePointerTool } from '../tools/computer-tools';
import { agentComputerRuntime } from '../computer/agent-computer-service-runtime';
import { operateAgentAttachment } from '../documents/attachment-documents';
import { runAgentDocument } from '../documents/document-runner';
import { readAgentLibraryText } from '../agent-library-text-reader';
import type { AgentChatRequest, AgentMemoryProposal, AgentPerceptionSnapshot } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import { readAgentOperationJournal } from '../agent-operation-journal';
import { normalizeAgentLibraryReadResult } from '../../../../src/shared/agent/agent-library-query';
import { hashAgentToolInputForPreparation, type AgentToolExecutionContext, type AgentToolMainPreparationIdentity, type AgentToolSnapshot } from '../agent-tool-registry';
import type { AgentToolMainAiDestinationSnapshot } from '../agent-ai-destination';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { AGENT_READ_DEFAULT_OUTPUT_TOKENS } from '../agent-text-reader';
import type { AgentOrchestratorOptions } from './contracts';
import type { ActiveRunLookup, ToolInvocation } from './tool-invocation';
import { now, throwIfAborted } from './run-helpers';

type ToolLibraryReaders = Pick<AgentOrchestratorOptions, 'readLibraryMetadata' | 'readLibraryText'>;

export function createToolResources(
  options: ToolLibraryReaders, getActiveRun: ActiveRunLookup,
  resolveSessionStore: NonNullable<AgentOrchestratorOptions['getSessionStore']>,
  resolveMemoryStore: NonNullable<AgentOrchestratorOptions['getMemoryStore']>,
) {
  return function bindResources(
    invocation: ToolInvocation, tool: AgentToolSnapshot | null, aiDestination: AgentToolMainAiDestinationSnapshot,
    capabilitySnapshot: AgentRunCapabilitySnapshot, context: () => Pick<AgentToolExecutionContext, 'perception'>,
    perception: AgentChatRequest['perception'], onPerception: (next: AgentChatRequest['perception']) => void,
    readOutputTokenBudget?: number,
  ) {
    const { sender, sessionId, runId, toolRunId, input, signal, accessGuard } = invocation;
    const acceptRendererPerception = async (next: AgentPerceptionSnapshot) => {
      if (!accessGuard) { onPerception(next); return; }
      try {
        const filtered = await accessGuard.initialPerception(next);
        if (filtered) onPerception(filtered);
      } catch { /* A refresh failure cannot erase an already committed result. */ }
    };

    // 授权完成时的快照继续用于准备与审批。工具内的元数据查询只更新本次执行的已知节点。
    function observeAccess() {
      if (!accessGuard) return;
      const executionContext = context();
      const known = new Map((executionContext.perception?.knownNodes || []).map(node => [node.id, node]));
      for (const node of accessGuard.observedNodes()) known.set(node.id, node);
      perception = { ...executionContext.perception, selectedNodes: executionContext.perception?.selectedNodes || [],
        collectedAt: now(), knownNodes: [...known.values()].slice(-500) };
      executionContext.perception = perception;
      onPerception(perception);
    }

    async function readNode(nodeId: number, requestSignal: AbortSignal) {
      await accessGuard?.authorizeResource(nodeId, false, toolRunId, false);
      return options.readLibraryText!({ sender, libraryId: Number(input.appContext.libraryId),
        ownerScope: input.ownerScope, sessionId, runId, toolRunId, signal: requestSignal,
        operation: { operation: 'stage-library-node', nodeId, includeDownloadUrl: true } });
    }

    const readers = {
      operateAttachment: (operation, query) => operateAgentAttachment(getAgentAttachmentStore(),
        { ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId) }, sessionId,
        operation, query, signal, readOutputTokenBudget ?? AGENT_READ_DEFAULT_OUTPUT_TOKENS),
      readAttachment: async query => {
        signal.throwIfAborted();
        const result = await operateAgentAttachment(getAgentAttachmentStore(), { ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId) }, sessionId,
          'read', query, signal, readOutputTokenBudget ?? AGENT_READ_DEFAULT_OUTPUT_TOKENS);
        signal.throwIfAborted(); return result;
      },
      readOutputTokenBudget,
      readLibraryDocumentImage: async ({ nodeId, format, page }, requestSignal) => {
        await accessGuard?.authorizeResource(nodeId, false, toolRunId, false);
        const bytes = await (options.readLibraryText || readAgentLibraryText)({ sender, libraryId: Number(input.appContext.libraryId), ownerScope: input.ownerScope,
          sessionId, runId, toolRunId, signal: requestSignal, operation: { operation: 'stage-library-node', nodeId, includeDownloadUrl: true } });
        const rendered = await runAgentDocument({ format, operation: 'render', bytes, page }, requestSignal);
        if (!rendered.png) throw new Error('文档工具没有生成页面图片');
        const store = getAgentAttachmentStore();
        const scope = { ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId) };
        const image = await store.import({ ...scope, name: `library-node-${nodeId}-page-${rendered.page}.png`, base64: Buffer.from(rendered.png).toString('base64') });
        try { await store.bind(scope, [image.id], sessionId); } catch (error) { await store.discard(scope, image.id).catch(() => undefined); throw error; }
        return { imageId: image.id, fileName: image.name, page: rendered.page, pageCount: rendered.pageCount, warnings: rendered.warnings };
      },
      ...(options.readLibraryText ? { readLibraryText: readNode, readLibraryDocument: readNode } : {}),
      sessionId,
      readOperationJournal: (operationId: string, operationSignal: AbortSignal) => readAgentOperationJournal({
        operationId, signal: operationSignal,
        readSession: async () => (await resolveSessionStore()).getSession(sessionId, input.ownerScope, Number(input.appContext.libraryId)),
      }),
      ...(options.readLibraryMetadata ? { readLibraryMetadata: async (query, requestSignal) => {
        await accessGuard?.authorizeQuery(query, false, toolRunId);
        const libraryId = Number(input.appContext.libraryId);
        const data = normalizeAgentLibraryReadResult(await options.readLibraryMetadata!({
          sender, libraryId, ownerScope: input.ownerScope, sessionId, runId, toolRunId,
          signal: requestSignal, operation: { operation: 'query-library-metadata', query },
        }), libraryId);
        await accessGuard?.checkMetadata(data, toolRunId);
        const known = new Map((context().perception?.knownNodes || []).map(node => [node.id, node]));
        for (const node of [...(data.entries || []), ...(data.node ? [data.node] : []), ...(data.directory ? [data.directory] : [])]) {
          known.delete(node.id); known.set(node.id, node);
        }
        const next = { selectedNodes: [], collectedAt: now(), ...perception, knownNodes: Array.from(known.values()).slice(-500) };
        context().perception = next;
        onPerception(next);
        return data;
      } } satisfies Pick<AgentToolExecutionContext, 'readLibraryMetadata'> : {}),
    } satisfies Partial<AgentToolExecutionContext>;
    const execution = {
      ...bindPointerCleanup(invocation, tool, getActiveRun, aiDestination, capabilitySnapshot),
      ...readers,
      saveMemoryProposal: bindMemoryProposal(invocation, resolveMemoryStore),
    };
    return { execution, observeAccess, acceptRendererPerception, get snapshot() { return perception; } };
  };
}

function bindMemoryProposal(
  { input, sessionId, runId }: Pick<ToolInvocation, 'input' | 'sessionId' | 'runId'>,
  resolveMemoryStore: NonNullable<AgentOrchestratorOptions['getMemoryStore']>,
): NonNullable<AgentToolExecutionContext['saveMemoryProposal']> {
  return async (proposal: AgentMemoryProposal, operationSignal: AbortSignal) => {
    const libraryId = Number(input.appContext.libraryId);
    if (proposal.scope === 'library' && (!Number.isSafeInteger(libraryId) || libraryId <= 0)) {
      throw new Error('当前没有可绑定长期记忆的资料库');
    }
    throwIfAborted(operationSignal);
    const memoryStore = await resolveMemoryStore();
    throwIfAborted(operationSignal);
    const saved = await memoryStore.create({
      id: crypto.randomUUID(),
      ...(proposal.scope === 'library' ? { libraryId } : {}),
      now: now(),
      ownerScope: input.ownerScope,
      proposal,
      sourceRunId: runId,
      sourceSessionId: sessionId,
    });
    if (!operationSignal.aborted) return saved;

    const reverted = await memoryStore.delete({
      id: saved.id,
      libraryId,
      ownerScope: input.ownerScope,
      revision: saved.revision,
    });
    if (!reverted) {
      throw new Error('Agent 已取消，但长期记忆写入无法回滚');
    }
    throwIfAborted(operationSignal);
    return saved;
  };
}

function bindPointerCleanup(
  invocation: ToolInvocation,
  tool: AgentToolSnapshot | null,
  getActiveRun: ActiveRunLookup,
  aiDestination: AgentToolMainAiDestinationSnapshot,
  capabilitySnapshot: AgentRunCapabilitySnapshot,
): Pick<AgentToolExecutionContext, 'hideComputerPointer'> {
  if (!isBuiltinComputerHidePointerTool(tool)) return {};
  return { hideComputerPointer: async operationSignal => {
    const { sessionId, runId, sender, input, toolRunId, call } = invocation;
    throwIfAborted(operationSignal);
    const activeRun = getActiveRun(sessionId);
    if (!activeRun || activeRun.runId !== runId || activeRun.ownerWebContentsId !== sender.id || sender.isDestroyed()) {
      throw new Error('AI箭头隐藏运行已结束');
    }
    const libraryId = Number(input.appContext.libraryId);
    if (!Number.isSafeInteger(libraryId) || libraryId <= 0) throw new Error('AI箭头隐藏缺少有效的资料库身份');
    const identity: AgentToolMainPreparationIdentity = Object.freeze({
      aiDestinationIdentity: aiDestination.identity,
      callId: call.id,
      libraryId,
      ownerScope: Object.freeze(normalizeAgentOwnerScope(input.ownerScope)),
      ownerWebContentsId: sender.id,
      // Lifecycle identity only; this does not create or authorize a prepared action.
      preparedActionId: crypto.randomUUID(),
      runCapabilityIdentity: capabilitySnapshot.identity,
      runId,
      sessionId,
      toolInputHash: hashAgentToolInputForPreparation(call.input),
      toolName: tool.name,
      toolRegistrationId: tool.registrationId,
      toolRunId,
    });
    const result = await agentComputerRuntime.hidePointerForRun(identity, operationSignal);
    throwIfAborted(operationSignal);
    return { ok: result.closeConfirmed, message: result.closeConfirmed ? '当前Run的AI箭头已隐藏' : 'AI箭头关闭未确认',
      data: { closeConfirmed: result.closeConfirmed } };
  } };
}
