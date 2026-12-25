import crypto from 'node:crypto';
import type { AgentNonAssistantMessage, AgentOwnerScope } from '@/shared/agent/agent.types';
import { sanitizeAgentSensitiveText } from '../agent-sensitive-data';

const MAX_AGENT_ERROR_MESSAGE_CHARACTERS = 4_000;

export function now(): string {
  return new Date().toISOString();
}

export function normalizeAgentErrorMessage(error: unknown, fallback: string): string {
  const source = error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : fallback;
  return sanitizeAgentSensitiveText(
    source.slice(0, MAX_AGENT_ERROR_MESSAGE_CHARACTERS),
  ).trim() || fallback;
}

export function createMessage(
  sessionId: string,
  runId: string,
  role: AgentNonAssistantMessage['role'],
  content: string,
  tool?: { callId: string; name: string },
): AgentNonAssistantMessage {
  return {
    content,
    createdAt: now(),
    id: crypto.randomUUID(),
    role,
    runId,
    sessionId,
    ...(tool ? { toolCallId: tool.callId, toolName: tool.name } : {}),
  };
}

export function isAbortError(error: unknown, signal: AbortSignal): boolean {
  if (signal.aborted) return true;
  return error instanceof Error && error.name === 'AbortError';
}

export function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  const error = new Error('Agent 任务已取消');
  error.name = 'AbortError';
  throw error;
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  const serialized = JSON.stringify(value);
  return serialized === undefined ? 'null' : serialized;
}

export function hashToolInput(value: unknown): string {
  return crypto.createHash('sha256').update(stableJson(value)).digest('hex');
}

export function sameOwnerScope(left: AgentOwnerScope, right: AgentOwnerScope): boolean {
  return left.accountScope === right.accountScope && left.backendScope === right.backendScope;
}

export function abortError(message = 'Agent 任务已取消'): Error {
  const error = new Error(message);
  error.name = 'AbortError';
  return error;
}
