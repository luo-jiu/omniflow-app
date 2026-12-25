import type {
  AgentMemoryCursor,
  AgentMemoryDeleteRequest,
  AgentMemoryItem,
  AgentMemoryPage,
  AgentMemoryUpdateRequest,
  AgentOwnerScope,
} from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AgentMemoryStore } from '../agent-memory-store';
import { createStructuredAgentMemoryRetriever, type AgentMemoryRetrievalInput } from '../agent-memory-retriever';
import { getAgentPersistenceRuntime } from '../agent-persistence-runtime';
import type { AgentOrchestratorOptions } from './contracts';
import { now } from './run-helpers';

export function createMemoryOperations(options: Pick<AgentOrchestratorOptions, 'getMemoryStore' | 'retrieveMemories'> & {
  hasCustomSessionStore: boolean;
}) {
  const resolveMemoryStore = options.getMemoryStore || (
    options.hasCustomSessionStore
      ? async (): Promise<AgentMemoryStore> => {
          throw new Error('测试运行时未配置长期记忆 Store');
        }
      : async () => (await getAgentPersistenceRuntime()).memoryStore
  );
  const retrieveMemories = options.retrieveMemories || (
    options.hasCustomSessionStore && !options.getMemoryStore
      ? async () => []
      : async (input: AgentMemoryRetrievalInput) => (
          createStructuredAgentMemoryRetriever(await resolveMemoryStore()).retrieve(input)
        )
  );

  async function listMemories(
    ownerScope: AgentOwnerScope,
    libraryId: number,
    query = '',
    cursor?: AgentMemoryCursor,
  ): Promise<AgentMemoryPage> {
    return (await resolveMemoryStore()).list(
      normalizeAgentOwnerScope(ownerScope),
      libraryId,
      query,
      cursor,
    );
  }

  async function updateMemory(input: AgentMemoryUpdateRequest): Promise<AgentMemoryItem> {
    return (await resolveMemoryStore()).update({
      application: input.application,
      content: input.content,
      id: input.id,
      libraryId: input.libraryId,
      now: now(),
      ownerScope: normalizeAgentOwnerScope(input.ownerScope),
      reason: input.reason,
      revision: input.revision,
      title: input.title,
    });
  }

  async function deleteMemory(input: AgentMemoryDeleteRequest): Promise<boolean> {
    const deleted = await (await resolveMemoryStore()).delete({
      id: input.id,
      libraryId: input.libraryId,
      ownerScope: normalizeAgentOwnerScope(input.ownerScope),
      revision: input.revision,
    });
    if (!deleted) throw new Error('长期记忆已被修改、删除或不属于当前资料库');
    return true;
  }

  return { resolveMemoryStore, retrieveMemories, listMemories, updateMemory, deleteMemory };
}
