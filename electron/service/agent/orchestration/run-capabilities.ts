import { isAgentRendererMutationTool } from '../../../../src/shared/agent/agent-library-actions';
import type { AgentChatRequest, AgentPerceptionSnapshot, AgentToolResult } from '@/shared/agent/agent.types';
import type { AgentProviderMessage, AgentProviderToolCall } from '../agent-provider-model';
import {
  estimateAgentFixedInputTokens,
  estimateAgentProviderMessagesTokens,
  estimateAgentProviderTurnTokens,
} from '../agent-context-projection';
import type { AgentModelAdapter } from '../agent-model-adapter';
import {
  buildAgentFallbackContextMessages,
  buildAgentFallbackSystemPrompt,
  buildAgentSystemPrompt,
} from '../agent-prompt-assembler';
import { createAgentPlanControlTool } from '../agent-plan-model';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { resolveAgentSkillActivationResult } from '../skills/skill-activate-tool';
import { AGENT_SKILL_ACTIVATE_TOOL_NAME } from '../skills/agent-skill.types';
import { stableJson } from './run-helpers';
import { updatePerceptionAfterLibraryMutation } from './perception';

const AVAILABLE_PERCEPTION_BUDGET_PROBE: AgentPerceptionSnapshot = {
  collectedAt: '',
  selectedNodes: [],
};

function getActivatedSkillId(result: AgentToolResult): string | undefined {
  if (!result.ok || !result.data || typeof result.data !== 'object' || Array.isArray(result.data)) {
    return undefined;
  }
  const skillId = String((result.data as Record<string, unknown>).skillId || '').trim();
  return skillId || undefined;
}

function getSkillActivationContextResult(
  result: AgentToolResult,
  loadedSkillIds: ReadonlySet<string>,
): AgentToolResult {
  const skillId = getActivatedSkillId(result);
  if (!skillId || !loadedSkillIds.has(skillId)) return result;
  const data = result.data as Record<string, unknown>;
  return {
    data: {
      alreadyLoaded: true,
      instructionsHash: data.instructionsHash,
      skillId,
      version: data.version,
    },
    message: `Skill ${skillId}（${data.version}）已加载；继续使用上下文中的完整说明，无需重复加载`,
    ok: true,
  };
}

export type RunCapabilities = ReturnType<typeof createRunCapabilities>;
export type CapabilityView = ReturnType<RunCapabilities['view']>;

export function createRunCapabilities(
  input: Pick<AgentChatRequest, 'appContext' | 'perception'>,
  capabilitySnapshot: AgentRunCapabilitySnapshot,
  modelAdapter: AgentModelAdapter,
) {
  const skillSummaries = capabilitySnapshot.skillSnapshot.listSummaries();
  const omittedSkillCount = capabilitySnapshot.skillSnapshot.omittedSkillCount;
  const getProviderCapabilityView = (activeSkillId?: string) => {
    const visibleTools = capabilitySnapshot.listTools(activeSkillId);
    return {
      availableBusinessToolNames: new Set(
        capabilitySnapshot.listBusinessTools(activeSkillId).map(tool => tool.name),
      ),
      capabilities: visibleTools.map(tool => tool.name),
      providerTools: modelAdapter.toolCalling
        ? [createAgentPlanControlTool(visibleTools.filter(tool => tool.kind === 'business').map(tool => tool.name)), ...visibleTools]
        : [],
    };
  };
  let currentPerception = input.perception;
  // The Run snapshot freezes each Skill version. Successful activation
  // bodies remain protected from compaction, so later loads need only an
  // identity receipt. activeSkillId stays the most recent ID for existing
  // Tool dispatch interfaces; it does not limit available Skills or Tools.
  const loadedSkillIds = new Set<string>();
  let activeSkillId: string | undefined;

  type View = ReturnType<typeof getProviderCapabilityView>;
  function systemPrompt(view: View, perception = currentPerception) {
    return buildAgentSystemPrompt(
      input.appContext, perception, view.capabilities, skillSummaries, omittedSkillCount, modelAdapter,
    );
  }

  const initialCapabilityView = getProviderCapabilityView();
  const initialSystemPrompt = systemPrompt(initialCapabilityView);
  const initialFallbackSystemPrompt = buildAgentFallbackSystemPrompt(
    input.appContext,
    input.perception,
    modelAdapter,
  );
  const fallbackContextMessages = buildAgentFallbackContextMessages(input.perception);
  const fixedInputTokens = Math.max(
    estimateAgentFixedInputTokens(
      [initialSystemPrompt],
      initialCapabilityView.providerTools,
    ),
    estimateAgentFixedInputTokens([initialFallbackSystemPrompt], [])
      + estimateAgentProviderMessagesTokens(fallbackContextMessages),
  );

  function previewActivation(toolCalls: AgentProviderToolCall[], view: View) {
    const unchanged = { minimumContinuationCapabilityView: view, expectedActivationResult: undefined };
    const [call] = toolCalls;
    if (toolCalls.length !== 1 || call.name !== AGENT_SKILL_ACTIVATE_TOOL_NAME || call.inputError) return unchanged;
    const tool = capabilitySnapshot.getTool(call.name, activeSkillId);
    if (!tool || !capabilitySnapshot.validateInput(call.name, call.input, activeSkillId, tool.registrationId).ok) {
      return unchanged;
    }
    const expectedActivationResult = resolveAgentSkillActivationResult(call.input, {
      activeSkillId, runCapabilitySnapshot: capabilitySnapshot,
    });
    return {
      expectedActivationResult,
      minimumContinuationCapabilityView: getProviderCapabilityView(getActivatedSkillId(expectedActivationResult) || activeSkillId),
    };
  }

  function receivePerception(nextPerception: AgentChatRequest['perception']) {
    currentPerception = nextPerception ? {
      ...nextPerception,
      knownNodes: Array.from(new Map([
        ...(currentPerception?.knownNodes || []),
        ...(nextPerception.knownNodes || []),
      ].filter(node => node.libraryId === input.appContext.libraryId)
        .map(node => [node.id, node])).values()).slice(-500),
    } : currentPerception;
  }

  function afterMutation(call: AgentProviderToolCall, result: AgentToolResult) {
    if (isAgentRendererMutationTool(call.name)
      && !['directory.create', 'file.copy', 'file.write'].includes(call.name) && result.ok && currentPerception) {
      const nodeId = (result.data as { nodeId?: number } | undefined)?.nodeId;
      currentPerception = updatePerceptionAfterLibraryMutation(currentPerception, call.name, nodeId);
    }
  }

  function acceptActivation(result: AgentToolResult, expectedActivationResult: AgentToolResult) {
    if (stableJson(result) !== stableJson(expectedActivationResult)) {
      throw new Error('Agent Skill 激活结果与预检不一致；当前 Skill 未激活');
    }
    const activatedSkillId = getActivatedSkillId(result);
    if (activatedSkillId) activeSkillId = activatedSkillId;
  }

  return {
    fixedInputTokens,
    fallbackContextMessages,
    get perception() { return currentPerception; },
    get activeSkillId() { return activeSkillId; },
    view: () => getProviderCapabilityView(activeSkillId),
    systemPrompt,
    estimateContinuation(view: View, messages: readonly AgentProviderMessage[]) {
      // A renderer Tool may establish perception only after its side effect has committed.
      const states = currentPerception ? [currentPerception] : [undefined, AVAILABLE_PERCEPTION_BUDGET_PROBE];
      return Math.max(...states.map(perception => estimateAgentProviderTurnTokens({
        messages, systemPrompt: systemPrompt(view, perception), tools: view.providerTools,
      })));
    },
    receivePerception,
    afterMutation,
    previewActivation,
    acceptActivation,
    activationContext: (result: AgentToolResult) => getSkillActivationContextResult(result, loadedSkillIds),
    markSkillLoaded(result: AgentToolResult) {
      const loadedSkillId = getActivatedSkillId(result);
      if (loadedSkillId) loadedSkillIds.add(loadedSkillId);
    },
  };
}
