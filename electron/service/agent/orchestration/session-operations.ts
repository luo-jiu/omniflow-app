import type { AgentFileChangeStore } from '../agent-file-change-store';
import { getAgentAttachmentStore } from '../agent-attachment-runtime';
import type { WebContents } from 'electron';
import type {
  AgentChatRequest,
  AgentOwnerScope,
  AgentSessionCursor,
  AgentSessionPage,
  AgentSessionSnapshot,
  AgentSessionSummary,
} from '@/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import type { AIServiceRuntimeConnection } from '../../aiServiceClientModel';
import { generateAgentSessionTitle, sessionTitleFromPrompt } from '../agent-session-title';
import {
  normalizeAgentSessionGroupInput,
  type AgentSessionGroupInput,
  type AgentSessionOrganizationInput,
  type AgentSessionListFilter,
} from '../../../../src/shared/agent/agent-session-management';
import { projectAgentSessionForRenderer } from '../agent-renderer-projection';
import type { AgentSessionStore } from '../agent-session-store';
import type { AgentRunLifecycle } from './run-lifecycle';
import { emit } from './events';
import { now } from './run-helpers';

interface SessionDependencies {
  resolveSessionStore: () => Promise<AgentSessionStore>;
  resolveFileChangeStore: () => Promise<AgentFileChangeStore>;
  generateTitle?: typeof generateAgentSessionTitle;
  isShuttingDown: () => boolean;
  runs: Pick<AgentRunLifecycle, 'getActiveRun' | 'isSessionBusy' | 'assertSessionIdle' | 'assertGroupIdle'>;
}

export function createSessionOperations({
  resolveSessionStore, resolveFileChangeStore, generateTitle, isShuttingDown, runs,
}: SessionDependencies) {
  const activeTitleTasks = new Map<string, { controller: AbortController; ownerWebContentsId: number }>();

  function scheduleSessionTitle(
    sender: WebContents,
    store: AgentSessionStore,
    session: AgentSessionSnapshot,
    runId: string,
    input: AgentChatRequest,
    connection: AIServiceRuntimeConnection,
    answer: string,
  ) {
    if (isShuttingDown() || activeTitleTasks.has(session.id) || session.runs.length !== 1
      || session.runs[0].id !== runId || session.title !== sessionTitleFromPrompt(input.userPrompt)) return;
    const controller = new AbortController();
    const task = { controller, ownerWebContentsId: sender.id };
    activeTitleTasks.set(session.id, task);
    const timer = setTimeout(() => controller.abort(), 15_000);
    void (async () => {
      const current = await store.getSession(session.id, input.ownerScope, Number(input.appContext.libraryId));
      if (controller.signal.aborted || !current || current.title !== session.title || current.runs.length !== 1) return;
      const title = await (generateTitle || generateAgentSessionTitle)({
        prompt: input.userPrompt, answer, model: input.model, profileId: input.profileId,
        connection, signal: controller.signal,
      });
      if (!title || controller.signal.aborted) return;
      const updated = await store.setGeneratedSessionTitle({
        sessionId: session.id, runId, ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId),
        expectedTitle: current.title, expectedUpdatedAt: current.updatedAt, title,
      });
      if (updated && !controller.signal.aborted) emit(sender, {
        sessionId: session.id, runId, type: 'session-title-updated',
        ownerScope: input.ownerScope, libraryId: Number(input.appContext.libraryId),
      });
    })().catch(() => undefined).finally(() => {
      clearTimeout(timer);
      if (activeTitleTasks.get(session.id) === task) activeTitleTasks.delete(session.id);
    });
  }

  async function listSessions(
    ownerScope: AgentOwnerScope,
    libraryId: number,
    query = '',
    cursor?: AgentSessionCursor,
    filter?: AgentSessionListFilter,
  ): Promise<AgentSessionPage> {
    return (await resolveSessionStore()).listSessions(
      normalizeAgentOwnerScope(ownerScope),
      libraryId,
      query,
      cursor,
      filter,
    );
  }

  async function getSession(
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    includeArchived = false,
  ): Promise<AgentSessionSnapshot> {
    const session = await (await resolveSessionStore()).getSession(
      sessionId,
      normalizeAgentOwnerScope(ownerScope),
      libraryId,
      includeArchived,
    );
    if (!session) throw new Error('Agent 会话不存在或不属于当前资料库');
    const activeItem = runs.getActiveRun(session.id)?.readAssistantItem?.();
    if (!activeItem) return projectAgentSessionForRenderer(session);
    let found = false;
    const messages = session.messages.map(message => {
      if (message.id !== activeItem.id) return message;
      found = true;
      return activeItem;
    });
    if (!found) messages.push(activeItem);
    return projectAgentSessionForRenderer({ ...session, messages });
  }

  async function renameSession(
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
    title: string,
  ): Promise<AgentSessionSummary> {
    const renamed = await (await resolveSessionStore()).renameSession(
      sessionId,
      normalizeAgentOwnerScope(ownerScope),
      libraryId,
      title,
      now(),
    );
    cancelTitle(sessionId);
    return renamed;
  }

  async function deleteSession(
    sessionId: string,
    ownerScope: AgentOwnerScope,
    libraryId: number,
  ): Promise<boolean> {
    if (runs.isSessionBusy(sessionId)) {
      throw new Error('Agent 正在处理消息，暂时不能删除该会话');
    }
    const sessionStore = await resolveSessionStore();
    const deletingSession = await sessionStore.getSession(sessionId, normalizeAgentOwnerScope(ownerScope), libraryId, true);
    if (!deletingSession?.archivedAt) throw new Error('请先归档会话，再从归档页面永久删除');
    const deleted = await sessionStore.deleteSession(
      sessionId,
      normalizeAgentOwnerScope(ownerScope),
      libraryId,
      true,
    );
    if (!deleted) throw new Error('Agent 会话不存在或不属于当前资料库');
    cancelTitle(sessionId);
    if (deletingSession.messages.some(message => message.attachments?.length)
      || deletingSession.toolActivities.some(activity => activity.call.name === 'computer.observe')) {
      await getAgentAttachmentStore().releaseSession({ ownerScope, libraryId }, sessionId).catch(() => undefined);
    }
    await resolveFileChangeStore().then(store => store.sweep()).catch(() => undefined);
    return true;
  }

  async function listGroups(owner: AgentOwnerScope, libraryId: number) {
    return (await resolveSessionStore()).listGroups(normalizeAgentOwnerScope(owner), libraryId);
  }
  async function saveGroup(owner: AgentOwnerScope, libraryId: number, value: AgentSessionGroupInput) {
    const input = normalizeAgentSessionGroupInput(value);
    const store = await resolveSessionStore();
    if (input.id) {
      const previous = await store.getGroup(owner, libraryId, input.id);
      if (!previous) throw new Error('会话组不存在');
      if (previous.access !== input.access || JSON.stringify(previous.directories) !== JSON.stringify(input.directories)) {
        runs.assertGroupIdle(owner, libraryId, input.id);
      }
    }
    return store.saveGroup(owner, libraryId, input, now());
  }
  async function deleteGroup(owner: AgentOwnerScope, libraryId: number, id: string, revision: number) {
    const store = await resolveSessionStore();
    runs.assertGroupIdle(owner, libraryId, id);
    return store.deleteGroup(owner, libraryId, id, revision);
  }
  async function organizeSession(id: string, owner: AgentOwnerScope, libraryId: number, value: AgentSessionOrganizationInput) {
    const store = await resolveSessionStore();
    if (runs.isSessionBusy(id)) {
      const current = await store.getSession(id, normalizeAgentOwnerScope(owner), libraryId);
      if (!current || (current.groupId || null) !== value.groupId) runs.assertSessionIdle(id);
    }
    const result = await store.organizeSession(id, owner, libraryId, value, now());
    return result;
  }
  async function archiveSession(id: string, owner: AgentOwnerScope, libraryId: number, archived: boolean, revision: number) {
    const store = await resolveSessionStore();
    runs.assertSessionIdle(id);
    const result = await store.archiveSession(id, owner, libraryId, archived, revision, now());
    cancelTitle(id);
    return result;
  }

  function cancelTitle(id: string) {
    activeTitleTasks.get(id)?.controller.abort();
  }

  function releaseTitles(ownerWebContentsId: number) {
    activeTitleTasks.forEach(task => {
      if (task.ownerWebContentsId === ownerWebContentsId) task.controller.abort();
    });
  }

  return {
    listSessions, getSession, renameSession, deleteSession,
    listGroups, saveGroup, deleteGroup, organizeSession, archiveSession,
    scheduleSessionTitle, releaseTitles,
    collectTitleOwners(owners: Set<number>) {
      activeTitleTasks.forEach(task => owners.add(task.ownerWebContentsId));
    },
    hasPendingTitles: () => activeTitleTasks.size > 0,
  };
}

export type AgentSessionOperations = ReturnType<typeof createSessionOperations>;
