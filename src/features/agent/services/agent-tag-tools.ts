import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { getTranslator } from '@/shared/i18n';
import { validFileLabelDelta } from '@/shared/agent/agent-file-labels';
import { localizeApiError } from '@/service/request/localize-api-error';
import { API_CONFIG } from '@/config/api';
import { auth } from '@/utils/auth';
import { createAgentOwnerScope, normalizeAgentOwnerScope, serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';
import type { AgentToolExecutionRequest, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentLibraryNode } from '@/shared/agent/agent-library-query';
import { queryLibraryTags, updateNodeTags, type NodeTagState } from '@/features/tag-management/services/tag.api';
import { IpcRequestError } from '@/service/request/ipcRequest';
import { notifyLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { reportAgentToolExecutionProgress } from './agent.api';
import { readAgentLibraryNode } from './agent-library.api';
import type { AgentRendererToolOutcome } from './agent-tool-executor';

export interface AgentTagToolDependencies {
  queryLibraryTags?: typeof queryLibraryTags;
  updateNodeTags?: (nodeId: number, input: { libraryId: number; addTagIds: number[]; removeTagIds: number[] }) => Promise<AgentNodeTagState>;
  beforeCommit?: () => Promise<void>;
  reportProgress?: typeof reportAgentToolExecutionProgress;
  onCommitted?: (result: AgentToolResult) => Promise<void> | void;
  notifyMutated?: typeof notifyLibraryNodesMutated;
  readLibraryNode?: typeof readAgentLibraryNode;
  assertOwner?: () => void;
  signal?: AbortSignal;
}

export type AgentNodeTagState = NodeTagState;

function validateState(state: AgentNodeTagState, nodeId: number, libraryId: number, add: number[], remove: number[]) {
  if (!state || state.nodeId !== nodeId || state.libraryId !== libraryId || state.dryRun !== false
    || !Number.isSafeInteger(state.parentId) || state.parentId < 0
    || !Array.isArray(state.tagIds) || !state.tagIds.every(positive)
    || new Set(state.tagIds).size !== state.tagIds.length
    || add.some(id => !state.tagIds.includes(id)) || remove.some(id => state.tagIds.includes(id))
    || !Array.isArray(state.affectedParentIds) || !state.affectedParentIds.every(positive)) {
    throw new Error(getTranslator(getCurrentAppLanguage())('agent.fileLabel.receipt'));
  }
  return state;
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export async function executeAgentTagTool(
  request: AgentToolExecutionRequest, deps: AgentTagToolDependencies = {},
): Promise<AgentRendererToolOutcome> {
  const t = getTranslator(getCurrentAppLanguage());
  let attempted = false;
  let committed: AgentToolResult | undefined;
  try {
    const owner = normalizeAgentOwnerScope(request.ownerScope);
    const checkOwner = () => {
      if (deps.assertOwner) deps.assertOwner();
      else if (serializeAgentOwnerScope(createAgentOwnerScope(API_CONFIG.BASE_URL, auth.getUserInfo()?.id))
        !== serializeAgentOwnerScope(owner)) throw new Error(t('agent.fileLabel.scope'));
    };
    const check = () => { deps.signal?.throwIfAborted(); checkOwner(); };
    check();
    const input = request.input as { libraryId: number; nodeId?: number; target?: AgentLibraryNode;
      keyword?: string; cursor?: string; limit?: number; addTagIds?: number[]; removeTagIds?: number[] };
    const permitted = request.toolName === 'tag.list'
      ? ['libraryId', 'nodeId', 'target', 'keyword', 'cursor', 'limit']
      : ['libraryId', 'nodeId', 'target', 'addTagIds', 'removeTagIds'];
    if (input && Object.keys(input).some(key => !permitted.includes(key))) {
      throw new Error(t('agent.fileLabel.invalid'));
    }
    if (!['tag.list', 'tag.update'].includes(request.toolName) || !input || !positive(input.libraryId)
      || input.libraryId !== request.appContext.libraryId
      || (input.nodeId !== undefined && !positive(input.nodeId))
      || (input.keyword !== undefined && (typeof input.keyword !== 'string' || input.keyword.length > 64))) {
      throw new Error(t('agent.fileLabel.invalid'));
    }
    const limit = input.limit ?? 10;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10
      || (input.cursor !== undefined && (typeof input.cursor !== 'string' || !input.cursor || input.cursor.length > 256))) {
      throw new Error(t('agent.fileLabel.paging'));
    }
    if (request.toolName === 'tag.update' && (input.nodeId === undefined || !validFileLabelDelta(input))) {
      throw new Error(t('agent.fileLabel.invalid'));
    }
    if (input.nodeId !== undefined) {
      const target = input.target;
      if (!target || target.id !== input.nodeId || target.libraryId !== input.libraryId) throw new Error(t('agent.fileLabel.invalid'));
      const fresh = await (deps.readLibraryNode || readAgentLibraryNode)(input.libraryId, input.nodeId);
      check();
      if (fresh.id !== target.id || fresh.libraryId !== target.libraryId || fresh.parentId !== target.parentId
        || fresh.name !== target.name || (fresh.ext || '') !== (target.ext || '') || fresh.type !== target.type
        || fresh.path !== target.path || (target.updatedAt !== undefined && fresh.updatedAt !== target.updatedAt)) {
        throw new Error(t('agent.fileLabel.target'));
      }
      if (request.toolName === 'tag.update') {
        const addTagIds = input.addTagIds ?? []; const removeTagIds = input.removeTagIds ?? [];
        if (deps.beforeCommit) await deps.beforeCommit();
        await (deps.reportProgress || reportAgentToolExecutionProgress)({ executionId: request.executionId, ownerScope: owner,
          libraryId: input.libraryId, runId: request.runId, sessionId: request.sessionId,
          phase: 'committing', progress: { message: t('agent.fileLabel.updating') } });
        check();
        attempted = true;
        const state = validateState(await (deps.updateNodeTags || updateNodeTags)(input.nodeId,
          { libraryId: input.libraryId, addTagIds, removeTagIds }), input.nodeId, input.libraryId, addTagIds, removeTagIds);
        committed = { ok: true, message: t('agent.fileLabel.updated'), data: { mutationCommitState: 'committed', operationId: request.executionId,
          nodeId: state.nodeId, libraryId: state.libraryId, affectedParentIds: state.affectedParentIds,
          addedTagIds: addTagIds, removedTagIds: removeTagIds } };
        try { await deps.onCommitted?.(committed); } catch { /* 最终完成阶段可重试提交回执。 */ }
        try {
          checkOwner();
          await (deps.notifyMutated || notifyLibraryNodesMutated)({ ...owner, libraryId: state.libraryId,
            affectedParentIds: state.affectedParentIds, nodeId: state.nodeId, fileLabelsChanged: true });
        } catch { committed = { ...committed, message: t('agent.fileLabel.refreshFailed') }; }
        try {
          check();
          const updated = await (deps.readLibraryNode || readAgentLibraryNode)(input.libraryId, input.nodeId);
          check();
          if (updated.id !== input.nodeId || updated.libraryId !== input.libraryId) throw new Error(t('agent.fileLabel.target'));
          return { committed: true, result: committed, perception: { knownNodes: [updated], selectedNodes: [], collectedAt: new Date().toISOString() } };
        } catch {
          return { committed: true, result: { ...committed, message: t('agent.fileLabel.stale', { message: committed.message?.replace(/[。.]$/, '') || t('agent.fileLabel.updated') }) } };
        }
      }
    }
    const page = await (deps.queryLibraryTags || queryLibraryTags)({ libraryId: input.libraryId,
      nodeId: input.nodeId, keyword: input.keyword, usage: 'file_label', cursor: input.cursor, limit,
      // 已绑定但停用的标签仍是正式关系，必须能够查看和移除。
      ...(input.nodeId === undefined ? { enabled: true } : {}),
    });
    check();
    if (!page || !Array.isArray(page.entries) || page.entries.length > limit || typeof page.hasMore !== 'boolean'
      || (page.hasMore && (typeof page.nextCursor !== 'string' || !page.nextCursor || page.nextCursor === input.cursor))
      || (page.nextCursor !== undefined && page.nextCursor.length > 256)
      || page.entries.some(tag => !positive(tag.id) || tag.libraryId !== input.libraryId
        || typeof tag.name !== 'string' || ![0, 1].includes(tag.enabled)
        || tag.usage !== 'file_label' || tag.legacy)
      || new Set(page.entries.map(tag => tag.id)).size !== page.entries.length) {
      throw new Error(t('agent.fileLabel.malformed'));
    }
    const result: AgentToolResult = { ok: true, message: t('agent.fileLabel.found', { count: page.entries.length }), data: {
      libraryId: input.libraryId, ...(input.nodeId ? { nodeId: input.nodeId } : {}),
      entries: page.entries.map(tag => ({ id: tag.id, name: tag.name, usage: tag.usage, color: tag.color, enabled: tag.enabled, ...(tag.deleted ? { deleted: true } : {}) })),
      hasMore: page.hasMore, ...(page.hasMore ? { nextCursor: page.nextCursor } : {}),
      ...(input.nodeId !== undefined ? { source: 'node_tag_rel', authoritativeRelations: true }
        : { source: 'library_resource_catalog' }),
      updateAvailable: true,
    } };
    if (new TextEncoder().encode(JSON.stringify(result)).byteLength > 8000) {
      throw new Error(t('agent.fileLabel.limit'));
    }
    return { result };
  } catch (error) {
    if (committed) return { committed: true, result: committed };
    const rejected = error instanceof IpcRequestError && error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status);
    const unknown = attempted && !rejected;
    return { result: { ok: false, message: unknown ? t('agent.fileLabel.unknown')
      : localizeApiError(error, t, error instanceof Error ? error.message.slice(0, 1000) : t('agent.fileLabel.invalid')),
      ...(request.toolName === 'tag.update' ? { data: { mutationCommitState: unknown ? 'commit_unknown' : 'uncommitted', operationId: request.executionId } } : {}) } };
  }
}
