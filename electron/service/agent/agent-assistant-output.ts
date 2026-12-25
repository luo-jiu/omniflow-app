import crypto from 'node:crypto';
import type { AgentAssistantItemSnapshot, AgentChatStreamEvent } from '@/shared/agent/agent.types';
import { AIServiceStreamLimitError, appendBoundedAIServiceStreamText } from '../aiServiceStreamLimits';
import type { AgentSessionStore } from './agent-session-store';

export const MAX_ASSISTANT_TURN_CHARACTERS = 64_000;
const MAX_ASSISTANT_RUN_CHARACTERS = 64_000;

interface AssistantTurn {
  item: AgentAssistantItemSnapshot;
  content: string;
  closed: boolean;
}

export async function openAgentAssistantTurn(store: AgentSessionStore, runId: string): Promise<AssistantTurn> {
  const item = await store.startAssistantItem({
    id: crypto.randomUUID(),
    now: new Date().toISOString(),
    runId,
  });
  return { item, content: '', closed: false };
}

type AssistantEvent = Extract<AgentChatStreamEvent, {
  type: 'assistant-item-started' | 'assistant-item-delta' | 'assistant-item-finished';
}>;

// One output per Run. Closing seals writes but the live text remains readable
// until the store settles the item, including a failed final write.
export function createAgentAssistantOutput(
  sessionId: string,
  runId: string,
  emit: (event: AssistantEvent) => void,
) {
  let current: AssistantTurn | undefined;
  let characters = 0;

  function checkLimit(text: string) {
    if (text.length > MAX_ASSISTANT_RUN_CHARACTERS - characters) {
      throw new AIServiceStreamLimitError('Agent 单次运行回答', MAX_ASSISTANT_RUN_CHARACTERS);
    }
  }

  function close(discard = false) {
    if (!current) throw new Error('Agent 最终回答缺少 assistant item');
    current.closed = true;
    return {
      content: discard ? '' : current.content,
      expectedRevision: current.item.assistantItem.revision,
      id: current.item.id,
    };
  }

  return {
    get characters() { return characters; },
    get hasTurn() { return Boolean(current); },
    snapshot: () => current && { ...current.item, content: current.content },
    start(turn: AssistantTurn) {
      current = turn;
      emit({ item: { ...turn.item, content: turn.content }, runId, sessionId, type: 'assistant-item-started' });
    },
    append(delta: string) {
      if (!current) throw new Error('Agent assistant turn 尚未开始');
      checkLimit(delta);
      if (current.closed) throw new Error('Agent assistant turn 已关闭');
      const offset = current.content.length;
      current.content = appendBoundedAIServiceStreamText(
        current.content, delta, MAX_ASSISTANT_TURN_CHARACTERS, 'Agent 单轮回答',
      );
      characters += delta.length;
      emit({ delta, itemId: current.item.id, offset, runId, sessionId, type: 'assistant-item-delta' });
    },
    countHiddenCandidate(text: string) {
      checkLimit(text);
      characters += text.length;
    },
    close: () => close(),
    discard: () => current ? close(true) : undefined,
    finish(item?: AgentAssistantItemSnapshot) {
      current = undefined;
      if (item) emit({ item, runId, sessionId, type: 'assistant-item-finished' });
    },
  };
}
