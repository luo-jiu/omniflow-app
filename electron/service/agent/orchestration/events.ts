import type { WebContents } from 'electron';
import type { AgentChatStreamEvent, AgentRunSnapshot } from '@/shared/agent/agent.types';
import { projectAgentChatStreamEventForRenderer } from '../agent-renderer-projection';
import type { AgentRunUpdate, AgentSessionStore } from '../agent-session-store';

export function emit(sender: WebContents, event: AgentChatStreamEvent): void {
  if (!sender.isDestroyed()) {
    sender.send('agent:chat:event', projectAgentChatStreamEventForRenderer(event));
  }
}

export function emitRunUpdated(sender: WebContents, sessionId: string, runId: string, run: AgentRunSnapshot) {
  emit(sender, { run, runId, sessionId, type: 'run-updated' });
}

export async function updateRunAndEmit(
  sender: WebContents,
  store: AgentSessionStore,
  sessionId: string,
  runId: string,
  update: AgentRunUpdate,
): Promise<AgentRunSnapshot> {
  const storedRun = await store.updateRun(runId, update);
  const runSnapshot = update.livePhase ? { ...storedRun, livePhase: update.livePhase } : storedRun;
  emitRunUpdated(sender, sessionId, runId, runSnapshot);
  return runSnapshot;
}

export async function updateRunAndEmitAfterApprovalCommit(
  sender: WebContents,
  store: AgentSessionStore,
  sessionId: string,
  runId: string,
  update: AgentRunUpdate,
): Promise<void> {
  try {
    await updateRunAndEmit(sender, store, sessionId, runId, update);
  } catch {
    // The approval CAS is authoritative; a projection failure cannot revive its stale card.
  }
}
