import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AgentSessionStore } from '../agent-session-store';
import { getAgentShellStorageRuntime } from '../shell/agent-shell-storage-runtime';
import type { AgentShellLogIdentity, AgentShellLogReadRequest } from '../shell/agent-shell-log-store';
import type { AgentShellLogPageRequestV1, AgentShellLogPageV1 } from '@/shared/agent/shell/agent-shell.types';
import type { AgentOrchestratorOptions } from './contracts';
import { MAX_AGENT_SESSION_ID_CHARACTERS } from './start-request';

export function createShellHistory(
  resolveSessionStore: () => Promise<AgentSessionStore>,
  readPage?: AgentOrchestratorOptions['readShellLogPage'],
) {
  const readShellLogPageFromStore = readPage || (async (
    request: AgentShellLogReadRequest,
  ) => (await getAgentShellStorageRuntime()).logStore.readPage(request));

  return async function readShellLogPage(input: AgentShellLogPageRequestV1): Promise<AgentShellLogPageV1> {
    if (!input || typeof input !== 'object' || input.version !== 1) {
      throw new Error('Agent Shell 日志请求无效');
    }
    const ownerScope = normalizeAgentOwnerScope(input.ownerScope);
    const libraryId = Number(input.libraryId);
    const sessionId = String(input.sessionId || '').trim();
    const runId = String(input.runId || '').trim();
    const toolRunId = String(input.toolRunId || '').trim();
    if (
      !Number.isSafeInteger(libraryId)
      || libraryId <= 0
      || !sessionId
      || sessionId.length > MAX_AGENT_SESSION_ID_CHARACTERS
      || !runId
      || runId.length > 200
      || !toolRunId
      || toolRunId.length > 200
    ) {
      throw new Error('Agent Shell 日志请求无效');
    }
    const session = await (await resolveSessionStore()).getSession(
      sessionId,
      ownerScope,
      libraryId,
    );
    const activity = session?.toolActivities.find(candidate => candidate.id === toolRunId);
    if (
      !activity
      || activity.sessionId !== sessionId
      || activity.runId !== runId
      || activity.call.name !== 'shell.run'
      || !activity.result?.data
      || typeof activity.result.data !== 'object'
      || Array.isArray(activity.result.data)
    ) {
      throw new Error('Agent Shell 日志不属于当前 Tool Run');
    }
    const resultData = activity.result.data as Record<string, unknown>;
    const executionId = String(resultData.executionId || '');
    const logRef = String(resultData.logRef || '');
    if (
      !executionId
      || executionId.length > 200
      || !/^log:v1:[a-f0-9]{64}$/u.test(logRef)
    ) {
      throw new Error('Agent Shell Tool Run 没有可读取的详细日志');
    }
    const identity: AgentShellLogIdentity = {
      executionId,
      owner: { ...ownerScope, sessionId },
      runId,
      sessionId,
      toolRunId,
    };
    return readShellLogPageFromStore({
      ...identity,
      logRef,
      ...(input.afterSequence === undefined ? {} : { afterSequence: input.afterSequence }),
      ...(input.cursor === undefined ? {} : { cursor: input.cursor }),
      ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
      ...(input.maxFrames === undefined ? {} : { maxFrames: input.maxFrames }),
    });
  };
}
