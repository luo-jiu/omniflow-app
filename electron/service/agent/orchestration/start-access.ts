import { createAgentPluginToolSnapshot } from '../agent-plugin-tool-adapter';
import type { WebContents } from 'electron';
import type { AgentOwnerScope, AgentPluginToolSource } from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AgentLibraryAccessGuard } from '../agent-library-access';
import { agentFileAuthorityBroker } from '../agent-file-authority-broker';
import { createAgentComputerTextAuditSourceResolver } from '../agent-tool-audit';
import { agentToolRegistry } from '../agent-tool-registry';
import type { AgentOrchestratorOptions } from './contracts';
import { sameOwnerScope } from './run-helpers';

// Freeze plugin provenance once, before filtering tools for the selected model.
export function captureToolAccess(getPluginTools?: AgentOrchestratorOptions['getPluginTools']) {
  const baseToolSnapshot = agentToolRegistry.createSnapshot();
  const pluginRegistrations = getPluginTools?.(baseToolSnapshot.tools.map(item => item.name)) ?? [];
  const combinedToolSnapshot = createAgentPluginToolSnapshot(baseToolSnapshot, pluginRegistrations);
  const resolveComputerTextAuditSource = createAgentComputerTextAuditSourceResolver(combinedToolSnapshot);
  const pluginTools = new Map<string, AgentPluginToolSource>();
  const pluginRenameTools = new Map<string, AgentPluginToolSource>();
  const pluginOutputTools = new Map<string, AgentPluginToolSource>();
  for (const tool of combinedToolSnapshot.tools) {
    if (!tool.pluginSource) continue;
    if (!tool.pluginOperation) pluginTools.set(tool.name, tool.pluginSource);
    else if (tool.pluginOperation === 'rename') pluginRenameTools.set(tool.name, tool.pluginSource);
    else if (tool.pluginOperation === 'file-output') pluginOutputTools.set(tool.name, tool.pluginSource);
  }
  return {
    combinedToolSnapshot, resolveComputerTextAuditSource,
    sources: { pluginTools, pluginRenameTools, pluginOutputTools },
  };
}

export function registerRunAccess(
  accessGuard: AgentLibraryAccessGuard,
  sender: WebContents,
  ownerScope: AgentOwnerScope,
  libraryId: number,
  sessionId: string,
  runId: string,
) {
  return agentFileAuthorityBroker.registerRunAccess(runId, {
    before: async request => {
      if (request.sessionId !== sessionId || request.libraryId !== libraryId || request.sender.id !== sender.id
        || !sameOwnerScope(normalizeAgentOwnerScope(request.ownerScope), ownerScope)) throw new Error('访问请求与运行范围不一致');
      const operation = request.operation;
      if (operation.operation === 'query-library-metadata') await accessGuard.authorizeQuery(operation.query, false, request.toolRunId);
      else if (operation.operation === 'stage-library-node') await accessGuard.authorizeResource(operation.nodeId, false, request.toolRunId, false);
      else if (operation.operation === 'resolve-library-directory') await accessGuard.authorizeDirectory(operation.directoryPath, true, request.toolRunId, false);
      else if (operation.operation === 'rename-library-files') await accessGuard.authorizeRename(operation.nodeIds, request.toolRunId, false);
      else if (operation.operation === 'publish-library-file') await accessGuard.authorizeResource(operation.parentId, true, request.toolRunId, false);
    },
    after: async (request, result) => {
      if (result.operation === 'query-library-metadata') await accessGuard.checkMetadata(result.data, request.toolRunId);
      if (result.operation === 'rename-library-files') await accessGuard.authorizeRename(result.nodes.map(node => node.id), request.toolRunId, false);
    },
  });
}
