import type { AgentPluginRenameRequest } from '../agent-plugin-rename';
import type { AgentPluginFileOutputRequest } from '../agent-plugin-file-output';
import type { AgentPluginToolSource } from '@/shared/agent/agent.types';
import type { AgentToolExecutionContext, AgentToolMainPreparationContext, AgentToolSnapshot } from '../agent-tool-registry';
import { createAgentAiDestinationSnapshot, type AgentToolMainAiDestinationSnapshot } from '../agent-ai-destination';
import type { AgentOrchestratorOptions } from './contracts';
import type { ActiveRunLookup, ToolInvocation } from './tool-invocation';
import { hashToolInput } from './run-helpers';

type ToolPluginServices = Pick<AgentOrchestratorOptions,
  'preparePluginRename' | 'executePluginRename' | 'preparePluginFileOutput' | 'executePluginFileOutput'
  | 'executePluginTool'>;

export function createToolPlugins(
  options: ToolPluginServices, getActiveRun: ActiveRunLookup,
  resolveRuntimeProfile: NonNullable<AgentOrchestratorOptions['getRuntimeProfile']>,
) {
  return function bindPlugins(
    invocation: ToolInvocation,
    tool: AgentToolSnapshot | null,
    aiDestination: AgentToolMainAiDestinationSnapshot,
    persistAndEmitProgress: AgentToolExecutionContext['onProgress'],
  ) {
    const { sender, sessionId, runId, toolRunId, signal, input, accessGuard } = invocation;
    // 资源授权可能等待用户，返回后再次核对原窗口、运行代次和 AI 目的地。
    function identityCheck(ended: string, changed: string) {
      return (requestSignal: AbortSignal) => {
        signal.throwIfAborted();
        requestSignal.throwIfAborted();
        const activeRun = getActiveRun(sessionId);
        if (!activeRun || activeRun.runId !== runId || activeRun.ownerWebContentsId !== sender.id || sender.isDestroyed()) throw new Error(ended);
        const current = createAgentAiDestinationSnapshot({ model: input.model, profileId: input.profileId, runtimeConnection: resolveRuntimeProfile(input.profileId) });
        if (current.identity !== aiDestination.identity) throw new Error(changed);
      };
    }

    const renameRequest = (source: AgentPluginToolSource, pluginInput: unknown, operationSignal: AbortSignal): AgentPluginRenameRequest => {
      if (tool?.pluginOperation !== 'rename' || !tool.pluginSource || !accessGuard
        || source.registrationId !== tool.registrationId || JSON.stringify(source) !== JSON.stringify(tool.pluginSource)
        || hashToolInput(pluginInput) !== hashToolInput(invocation.call.input)) throw new Error('重命名插件调用身份不匹配');
      const nodeIds = [...(pluginInput as { resources: number[] }).resources];
      const assertIdentity = identityCheck('重命名运行已结束', 'AI 目的地已变化，未继续改名');
      const assertCurrent = async (requestSignal: AbortSignal) => {
        assertIdentity(requestSignal); await accessGuard.authorizeRename(nodeIds, toolRunId, false); assertIdentity(requestSignal);
      };
      return { source: tool.pluginSource, input: pluginInput, aiDestinationId: aiDestination.identity, assertCurrent,
        authority: { sender, ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId), sessionId, runId, toolRunId,
          signal: AbortSignal.any([signal, operationSignal]), operation: { operation: 'rename-library-files', nodeIds, includeCredentials: false } } };
    };
    const outputRequest = (source: AgentPluginToolSource, pluginInput: unknown, operationSignal: AbortSignal): AgentPluginFileOutputRequest => {
      if (tool?.pluginOperation !== 'file-output' || !tool.pluginSource || !accessGuard
        || source.registrationId !== tool.registrationId || hashToolInput(source) !== hashToolInput(tool.pluginSource)
        || hashToolInput(pluginInput) !== hashToolInput(invocation.call.input)) throw new Error('插件产物调用身份不匹配');
      const outputInput = pluginInput as { resource: { nodeId: number }; destination: { parentId: number } };
      const nodeId = outputInput.resource.nodeId;
      const parentId = outputInput.destination.parentId;
      const assertIdentity = identityCheck('插件产物运行已结束', 'AI 目的地已变化');
      const assertCurrent = async (requestSignal: AbortSignal) => {
        assertIdentity(requestSignal); await accessGuard.authorizeOutput(nodeId, parentId, toolRunId, false); assertIdentity(requestSignal);
      };
      return { source: tool.pluginSource, input: pluginInput, aiDestinationId: aiDestination.identity,
        lifetimeSignal: signal, assertCurrent, onProgress: persistAndEmitProgress,
        authority: { sender, ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId), sessionId, runId, toolRunId,
          signal: AbortSignal.any([signal, operationSignal]), operation: { operation: 'stage-library-node', nodeId, includeDownloadUrl: true } } };
    };

    const execution: Pick<AgentToolExecutionContext, 'executePluginFileOutput' | 'executePluginRename' | 'executePluginTool'> = {
      executePluginFileOutput: async (source, pluginInput, preparation, commit, operationSignal) => {
        if (!options.executePluginFileOutput) throw new Error('插件文件产物执行能力未配置');
        return options.executePluginFileOutput(outputRequest(source, pluginInput, operationSignal), preparation, commit);
      },
      executePluginRename: async (source, pluginInput, preparation, commit, operationSignal) => {
        if (!options.executePluginRename) throw new Error('插件重命名提交能力未配置');
        const request = renameRequest(source, pluginInput, operationSignal);
        return options.executePluginRename(request, preparation, commit);
      },
      executePluginTool: async (source, pluginInput, operationSignal) => {
        if (!options.executePluginTool || !tool?.pluginSource || !accessGuard
          || source.registrationId !== tool.registrationId || JSON.stringify(source) !== JSON.stringify(tool.pluginSource)
          || hashToolInput(pluginInput) !== hashToolInput(invocation.call.input)) throw new Error('插件工具调用身份不匹配');
        const nodeId = Number((pluginInput as { resource?: { nodeId?: number } }).resource?.nodeId);
        const assertIdentity = identityCheck('插件工具运行已结束', 'AI 目的地已变化，请重新开始任务');
        const assertCurrent = async (requestSignal: AbortSignal) => {
          assertIdentity(requestSignal);
          await accessGuard.authorizeResource(nodeId, false, toolRunId, false);
          assertIdentity(requestSignal);
        };
        await assertCurrent(operationSignal);
        const result = await options.executePluginTool({ source: tool.pluginSource, input: pluginInput,
          authority: { sender, ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId), sessionId, runId, toolRunId,
            signal: AbortSignal.any([signal, operationSignal]), operation: { operation: 'stage-library-node', nodeId, includeDownloadUrl: true } },
          aiDestinationId: aiDestination.identity, assertCurrent });
        await assertCurrent(operationSignal);
        return result;
      },
    };
    const preparation: Pick<AgentToolMainPreparationContext, 'preparePluginRename' | 'preparePluginFileOutput'> = {
      ...(tool?.pluginOperation === 'file-output' ? {
        preparePluginFileOutput: async (source: AgentPluginToolSource, pluginInput: unknown, operationSignal: AbortSignal) => {
          if (!options.preparePluginFileOutput) throw new Error('插件文件产物准备能力未配置');
          return options.preparePluginFileOutput(outputRequest(source, pluginInput, operationSignal));
        },
      } : {}),
      ...(tool?.pluginOperation === 'rename' ? {
        preparePluginRename: async (source: AgentPluginToolSource, pluginInput: unknown, operationSignal: AbortSignal) => {
          if (!options.preparePluginRename) throw new Error('插件重命名提案能力未配置');
          return options.preparePluginRename(renameRequest(source, pluginInput, operationSignal));
        },
      } : {}),
    };

    return { execution, preparation };
  };
}
