import { ipcRequest } from '@/service/request/ipcRequest';
import { copyLibraryNode } from '@/features/file-explorer/services/file.api';
import { normalizeAgentLibraryNode } from '@/shared/agent/agent-library-query';
import type { AgentNodeConfig } from '@/shared/agent/agent-node-config';

export async function configureAgentLibraryNode(input: Partial<AgentNodeConfig> & {
  nodeId: number; libraryId: number; expectedUpdatedAt: string;
}): Promise<void> {
  const { nodeId, ...body } = input;
  await ipcRequest(`/v1/nodes/${nodeId}`, {
    method: 'PUT', body: JSON.stringify({ ...body, requireDirectory: true }),
  });
}

export async function copyAgentLibraryNode(input: Parameters<typeof copyLibraryNode>[0]) {
  const { node, copiedCount } = await copyLibraryNode(input);
  return { node: normalizeAgentLibraryNode(node, input.libraryId), copiedCount };
}
