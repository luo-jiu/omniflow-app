import { shouldCheckAgentCompletion } from '../agent-completion-check';
import { canResumeInterruptedReadTurn } from '../agent-transport-retry';
import { AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH } from '../agent-provider-model';
import { AGENT_SHELL_RUN_TOOL_NAME } from '../../../../src/shared/agent/shell/agent-shell.types';
import { hashToolInput } from './run-helpers';

const AGENT_TOOL_PROGRESS_MAX_CYCLE_LENGTH = 8;
const AGENT_TOOL_PROGRESS_REQUIRED_CYCLE_REPETITIONS = 3;
const AGENT_TOOL_PROGRESS_HISTORY_LIMIT = (
  AGENT_TOOL_PROGRESS_MAX_CYCLE_LENGTH * AGENT_TOOL_PROGRESS_REQUIRED_CYCLE_REPETITIONS
);

function claimUniqueAgentToolCallId(
  preferredId: string,
  seenIds: Set<string>,
  roundOrdinal: number,
  callOrdinal: number,
): string {
  const base = String(preferredId || `tool-call-${roundOrdinal}-${callOrdinal}`)
    .slice(0, AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH);
  if (!seenIds.has(base)) {
    seenIds.add(base);
    return base;
  }

  for (let attempt = 1; attempt <= seenIds.size + 1; attempt += 1) {
    const suffix = `-${roundOrdinal}-${callOrdinal}-${attempt}`
      .slice(-AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH);
    const candidate = `${base.slice(
      0,
      AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH - suffix.length,
    )}${suffix}`;
    if (seenIds.has(candidate)) continue;
    seenIds.add(candidate);
    return candidate;
  }

  throw new Error('Agent 无法分配唯一的 Tool 调用 ID');
}

const AGENT_SHELL_PROGRESS_VOLATILE_DATA_FIELDS = new Set([
  'durationMs',
  'executionId',
  'logRef',
]);

export interface AgentToolTurnProgressEntry {
  input: unknown;
  name: string;
  result: unknown;
}

function projectAgentToolTurnProgressEntry(
  entry: AgentToolTurnProgressEntry,
): AgentToolTurnProgressEntry {
  if (entry.name !== AGENT_SHELL_RUN_TOOL_NAME) return entry;
  const result = entry.result;
  if (!result || typeof result !== 'object' || Array.isArray(result)) return entry;
  const resultData = (result as Record<string, unknown>).data;
  if (!resultData || typeof resultData !== 'object' || Array.isArray(resultData)) return entry;
  return {
    ...entry,
    result: {
      ...(result as Record<string, unknown>),
      data: Object.fromEntries(
        Object.entries(resultData as Record<string, unknown>)
          .filter(([key]) => !AGENT_SHELL_PROGRESS_VOLATILE_DATA_FIELDS.has(key)),
      ),
    },
  };
}

function hashAgentToolTurnProgress(entries: AgentToolTurnProgressEntry[]): string {
  return hashToolInput(entries.map(projectAgentToolTurnProgressEntry));
}

function hasRepeatedAgentToolProgressCycle(history: readonly string[]): boolean {
  for (
    let cycleLength = 1;
    cycleLength <= AGENT_TOOL_PROGRESS_MAX_CYCLE_LENGTH;
    cycleLength += 1
  ) {
    const repeatedLength = cycleLength * AGENT_TOOL_PROGRESS_REQUIRED_CYCLE_REPETITIONS;
    if (history.length < repeatedLength) continue;
    const cycleStart = history.length - cycleLength;
    let matches = true;
    for (
      let repetition = 2;
      repetition <= AGENT_TOOL_PROGRESS_REQUIRED_CYCLE_REPETITIONS && matches;
      repetition += 1
    ) {
      const repeatedStart = history.length - (cycleLength * repetition);
      for (let offset = 0; offset < cycleLength; offset += 1) {
        if (history[repeatedStart + offset] !== history[cycleStart + offset]) {
          matches = false;
          break;
        }
      }
    }
    if (matches) return true;
  }
  return false;
}

// Per Run, never per provider request. A resumed read must retain both the
// previous side-effect barrier and all previously assigned call identifiers.
export function createRunProgress() {
  const seenToolCallIds = new Set<string>();
  let completionReviewPending = false;
  const recentToolTurnProgressHashes: string[] = [];
  let completedToolCalls = 0;
  let completionChecked = false;
  let interruptedReadContinuations = 0;
  let nonReadToolAttempted = false;
  const assertToolTurnMadeProgress = (entries: AgentToolTurnProgressEntry[]) => {
    recentToolTurnProgressHashes.push(hashAgentToolTurnProgress(entries));
    if (recentToolTurnProgressHashes.length > AGENT_TOOL_PROGRESS_HISTORY_LIMIT) {
      recentToolTurnProgressHashes.shift();
    }
    if (hasRepeatedAgentToolProgressCycle(recentToolTurnProgressHashes)) {
      throw new Error(
        'Agent 工具调用与结果形成重复且无进展的调用周期；已停止当前 Run 以避免无进展循环',
      );
    }
  };

  return {
    claimId(id: string, round: number, index: number) {
      return claimUniqueAgentToolCallId(id, seenToolCallIds, round + 1, index + 1);
    },
    assertToolTurnMadeProgress,
    attemptedNonRead() { nonReadToolAttempted = true; },
    completedTool() { completedToolCalls += 1; },
    resumeInterruptedRead(error: unknown, aborted: boolean, hasPartialContent: boolean) {
      if (!canResumeInterruptedReadTurn({
        error, aborted, nonReadToolAttempted, hasPartialContent, recoveries: interruptedReadContinuations,
      })) return 0;
      interruptedReadContinuations += 1;
      return interruptedReadContinuations;
    },
    shouldCheck(pendingToolCalls: number) {
      return shouldCheckAgentCompletion({
        checked: completionChecked, completedToolCalls, pendingToolCalls, nonReadToolAttempted,
      });
    },
    get reviewPending() { return completionReviewPending; },
    beginReview() {
      completionChecked = true;
      completionReviewPending = true;
    },
    finishReview() { completionReviewPending = false; },
  };
}

export type RunProgress = ReturnType<typeof createRunProgress>;
