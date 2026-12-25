import type { AIServiceRequestTier } from '../../../../src/shared/ai-fast-mode';
import type { AgentAttachment } from '../../../../src/shared/agent/agent-attachments';
import { resolveAIServiceRequestTier } from '../../aiServiceFastMode';
import type { AgentContextUsageSnapshot } from '../../../../src/shared/agent/agent-context-usage';
import type { AgentAppContext, AgentPerceptionSnapshot, AgentReasoningEffort } from '@/shared/agent/agent.types';
import { resolveAIServiceOutputTokenLimit, type AIServiceRuntimeConnection } from '../../aiServiceClientModel';
import {
  estimateAgentFixedInputTokens,
  estimateAgentProviderMessagesTokens,
  resolveAgentContextBudget,
  type AgentContextBudget,
} from '../agent-context-projection';
import { resolveAgentModelContextBudget, type AgentModelMetadata } from '../agent-model-context';
import {
  resolveAgentAdapterEffort,
  resolveAgentModelAdapter,
  restrictAgentToolsForModel,
  restrictAgentSkillsForModel,
  type AgentModelAdapter,
} from '../agent-model-adapter';
import {
  buildAgentFallbackContextMessages,
  buildAgentFallbackSystemPrompt,
  buildAgentSystemPrompt,
} from '../agent-prompt-assembler';
import { createAgentPlanControlTool } from '../agent-plan-model';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { builtInAgentSkillRegistry } from '../skills/agent-skill-runtime';
import type { AgentToolRegistrySnapshot } from '../agent-tool-registry';
import type { AgentOrchestratorOptions } from './contracts';

export interface FrozenRunModel {
  readonly runtimeConnection: AIServiceRuntimeConnection;
  readonly contextBudget: AgentContextBudget;
  readonly modelAdapter: AgentModelAdapter;
  readonly windowSource: AgentContextUsageSnapshot['windowSource'];
  readonly frozenServiceTier?: AIServiceRequestTier;
}

export function createRunModelResolver(
  budget?: AgentOrchestratorOptions['contextBudget'],
  resolveContextBudget?: AgentOrchestratorOptions['resolveContextBudget'],
) {
  return function resolveModel(
    runtimeConnection: AIServiceRuntimeConnection,
    metadata: AgentModelMetadata | undefined,
    selection: { model: string; requestedFastMode?: boolean; requestedReasoningEffort: AgentReasoningEffort },
    attachments: readonly AgentAttachment[],
  ): { modelRuntime: FrozenRunModel; reasoningEffort: AgentReasoningEffort } {
    const { model, requestedReasoningEffort, requestedFastMode } = selection;
    const frozenServiceTier = resolveAIServiceRequestTier(runtimeConnection, model, requestedFastMode);
    const modelAdapter = resolveAgentModelAdapter(runtimeConnection, model, metadata);
    if (modelAdapter.supportsImages === false && attachments.some(item => item.kind === 'image')) {
      throw new Error('当前模型不支持图片输入，请选择支持视觉的模型');
    }
    const reasoningEffort = resolveAgentAdapterEffort(modelAdapter, requestedReasoningEffort) || 'auto';
    const modelBudget = (resolveContextBudget ? resolveContextBudget({
        baseUrl: runtimeConnection.baseUrl,
        model,
        providerType: runtimeConnection.providerType,
      }) : resolveAgentModelContextBudget({
        baseUrl: runtimeConnection.baseUrl,
        model,
        providerType: runtimeConnection.providerType,
        metadata,
      })) || {};
    const windowSource: AgentContextUsageSnapshot['windowSource'] = budget || resolveContextBudget
      ? 'internal' : 'source' in modelBudget && (modelBudget.source === 'provider' || modelBudget.source === 'catalog') ? modelBudget.source : 'fallback';
    const contextBudget = resolveAgentContextBudget({
      ...modelBudget,
      ...(budget ? resolveAgentContextBudget(budget) : {}),
    });
    resolveAIServiceOutputTokenLimit(contextBudget.outputReserveTokens);
    return {
      modelRuntime: { runtimeConnection, contextBudget, modelAdapter, windowSource, frozenServiceTier },
      reasoningEffort,
    };
  };
}

export function restrictRunCapabilities(combinedToolSnapshot: AgentToolRegistrySnapshot, modelAdapter: AgentModelAdapter) {
  const toolSnapshot = restrictAgentToolsForModel(combinedToolSnapshot, modelAdapter);
  const skillSnapshot = restrictAgentSkillsForModel(builtInAgentSkillRegistry.createRunSnapshot(), toolSnapshot);
  const capabilityIds = Array.from(new Set(toolSnapshot.tools.flatMap(tool => [
    ...tool.availability.requiredCapabilities,
    ...tool.availability.optionalCapabilities,
  ])));
  return { toolSnapshot, skillSnapshot, capabilityIds };
}

export function estimateStartTokens(
  context: AgentAppContext,
  perception: AgentPerceptionSnapshot | undefined,
  modelAdapter: AgentModelAdapter,
  capabilitySnapshot: AgentRunCapabilitySnapshot,
  continuationInstruction: string,
) {
  const preflightVisibleTools = capabilitySnapshot.listTools();
  const preflightTools = modelAdapter.toolCalling ? [createAgentPlanControlTool(preflightVisibleTools.filter(tool => tool.kind === 'business').map(tool => tool.name)), ...preflightVisibleTools] : [];
  const preflightSkillSummaries = capabilitySnapshot.skillSnapshot.listSummaries();
  const preflightOmittedSkillCount = capabilitySnapshot.skillSnapshot.omittedSkillCount;
  const preflightFallbackContextMessages = buildAgentFallbackContextMessages(perception);
  const preflightFixedInputTokens = Math.max(
    estimateAgentFixedInputTokens([
      buildAgentSystemPrompt(
        context,
        perception,
        preflightVisibleTools.map(tool => tool.name),
        preflightSkillSummaries,
        preflightOmittedSkillCount,
        modelAdapter,
      ),
    ], preflightTools),
    estimateAgentFixedInputTokens([
      buildAgentFallbackSystemPrompt(context, perception, modelAdapter),
    ], []) + estimateAgentProviderMessagesTokens(preflightFallbackContextMessages),
  );
  return preflightFixedInputTokens + (continuationInstruction
    ? estimateAgentProviderMessagesTokens([{ role: 'user', content: continuationInstruction }]) : 0);
}
