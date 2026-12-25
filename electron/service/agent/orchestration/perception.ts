import { normalizeAgentNodeConfigFields } from '../../../../src/shared/agent/agent-node-config';
import type { AgentAppContext, AgentChatRequest, AgentPerceptionSnapshot } from '@/shared/agent/agent.types';
import { sanitizeAgentSensitiveText } from '../agent-sensitive-data';

const MAX_AGENT_ACTIVE_TOOL_ID_CHARACTERS = 100;
const MAX_AGENT_DIRECTORY_NAME_CHARACTERS = 500;

export function normalizeContext(input: AgentAppContext): AgentAppContext {
  const platform = input?.platform === 'darwin'
    || input?.platform === 'win32'
    || input?.platform === 'linux'
    ? input.platform
    : 'unknown';
  const selectedNodeIds = Array.isArray(input?.selectedNodeIds)
    ? Array.from(new Set(input.selectedNodeIds
      .map(value => Number(value))
      .filter(value => Number.isFinite(value) && value > 0)))
    : [];
  const directoryId = Number(input?.currentDirectory?.id);
  return {
    activeToolId: String(input?.activeToolId || '')
      .trim()
      .slice(0, MAX_AGENT_ACTIVE_TOOL_ID_CHARACTERS) || undefined,
    currentDirectory: Number.isFinite(directoryId) && directoryId > 0
      ? {
          id: directoryId,
          name: String(input.currentDirectory?.name || '')
            .trim()
            .slice(0, MAX_AGENT_DIRECTORY_NAME_CHARACTERS),
        }
      : undefined,
    libraryId: Number.isFinite(Number(input?.libraryId)) && Number(input.libraryId) > 0
      ? Number(input.libraryId)
      : undefined,
    platform,
    selectedNodeIds,
  };
}

export function normalizePerception(
  input: AgentChatRequest['perception'],
): AgentChatRequest['perception'] {
  if (!input || typeof input !== 'object') return undefined;
  const normalizeEntry = (value: unknown) => {
    if (!value || typeof value !== 'object') return null;
    const source = value as Record<string, unknown>;
    const id = Number(source.id);
    const name = String(source.name || '').trim();
    if (!Number.isFinite(id) || id <= 0 || !name) return null;
    const type = source.type === 'dir' || source.type === 'file' ? source.type : null;
    if (!type) return null;
    const fileSize = Number(source.fileSize);
    const storage = source.storage && typeof source.storage === 'object' && !Array.isArray(source.storage)
      ? source.storage as Record<string, unknown> : undefined;
    const providerAlias = sanitizeAgentSensitiveText(String(storage?.providerAlias || '')).trim().slice(0, 160);
    const providerLabel = sanitizeAgentSensitiveText(String(storage?.providerLabel || '')).trim().slice(0, 160);
    const availability: 'available' | 'unavailable' | 'unknown' = storage?.availability === 'available'
      || storage?.availability === 'unavailable' ? storage.availability : 'unknown';
    return {
      ...normalizeAgentNodeConfigFields(source),
      ...(providerAlias ? { storage: {
        providerAlias,
        ...(providerLabel ? { providerLabel } : {}),
        availability,
        ...(typeof storage?.observedAt === 'string' ? { observedAt: storage.observedAt.slice(0, 80) } : {}),
      } } : {}),
      ...(source.ext ? { ext: String(source.ext).slice(0, 80) } : {}),
      ...(Number.isFinite(fileSize) && fileSize >= 0 ? { fileSize } : {}),
      id,
      ...(source.mimeType ? { mimeType: String(source.mimeType).slice(0, 160) } : {}),
      name: name.slice(0, 500),
      type: type as 'dir' | 'file',
      ...(source.updatedAt ? { updatedAt: String(source.updatedAt).slice(0, 80) } : {}),
    };
  };
  const entries = Array.isArray(input.currentDirectory?.entries)
    ? input.currentDirectory.entries
      .slice(0, 200)
      .map(normalizeEntry)
      .filter((entry): entry is NonNullable<ReturnType<typeof normalizeEntry>> => entry !== null)
    : [];
  const selectedNodes = Array.isArray(input.selectedNodes)
    ? input.selectedNodes
      .slice(0, 20)
      .map(normalizeEntry)
      .filter((entry): entry is NonNullable<ReturnType<typeof normalizeEntry>> => entry !== null)
    : [];
  const directoryId = Number(input.currentDirectory?.id);
  const directoryName = String(input.currentDirectory?.name || '').trim();
  const suppliedCount = input.currentDirectory?.entryCount;
  const entryCount = Math.max(
    entries.length,
    typeof suppliedCount === 'number' && Number.isSafeInteger(suppliedCount) && suppliedCount >= 0
      ? suppliedCount : 0,
    Array.isArray(input.currentDirectory?.entries) ? input.currentDirectory.entries.length : 0,
  );
  return {
    ...(Number.isFinite(directoryId) && directoryId > 0 && directoryName
      ? {
          currentDirectory: {
            ...normalizeAgentNodeConfigFields(input.currentDirectory),
            entryCount,
            truncated: input.currentDirectory?.truncated === true || entryCount > entries.length,
            entries,
            id: directoryId,
            name: directoryName.slice(0, 500),
          },
        }
      : {}),
    selectedNodes,
    collectedAt: String(input.collectedAt || '').slice(0, 80),
  };
}

export function updatePerceptionAfterLibraryMutation(
  perception: AgentPerceptionSnapshot,
  toolName: string,
  nodeId?: number,
): AgentPerceptionSnapshot {
  if (toolName === 'file.delete' || toolName === 'node.configure') {
    // 配置提交后旧版本不能继续成为下一次配置的 observedSource；下一动作重新读取。
    return {
      ...perception,
      knownNodes: perception.knownNodes?.filter(node => node.id !== nodeId) || [],
      selectedNodes: [],
      currentDirectory: undefined,
    };
  }
  return {
    ...perception,
    knownNodes: perception.knownNodes?.filter(node => node.id === nodeId) || [],
    selectedNodes: [],
    currentDirectory: undefined,
  };
}
