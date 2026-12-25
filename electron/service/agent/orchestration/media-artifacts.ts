import { createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import type { WebContents } from 'electron';
import type {
  AgentMediaArtifactReleaseRequest,
  AgentMediaArtifactSaveRequest,
  AgentMediaArtifactSaveResult,
  AgentMediaArtifactUploadRequest,
  AgentMediaArtifactUploadResult,
  AgentMediaAudioExtractionRequest,
  AgentMediaAudioExtractionResult,
  AgentMediaInspectionRequest,
  AgentOwnerScope,
  AgentToolExecutionCommit,
  AgentToolExecutionProgressRequest,
  AgentToolResult,
} from '@/shared/agent/agent.types';
import { AGENT_AUDIO_OUTPUT_MIME_TYPES, isAgentAudioOutputFormat } from '../../../../src/shared/agent/agent.types';
import { normalizeAgentOwnerScope } from '../../../../src/shared/agent/agent-owner-scope';
import { agentMediaArtifactStore } from '../agent-media-artifact-store';
import { createAgentMediaArtifactUploadManager } from '../agent-media-artifact-upload';
import { extractAgentMediaAudio } from '../agent-media-audio-extractor';
import { inspectAgentMediaSource } from '../agent-media-inspector';
import { saveAgentMediaArtifactAs } from '../agent-media-save-as';
import { createAgentMediaUploadControlPlane } from '../agent-media-upload-control-plane';
import type { AgentToolBroker } from '../agent-tool-broker';
import { normalizeAgentAudioOutputFormat } from '../tools/media-extract-audio-tool';
import type { ActiveAgentRun, AgentOrchestratorOptions } from './contracts';

interface ActiveMediaArtifactSave {
  ownerWebContentsId: number;
  runId: string;
  task: Promise<AgentMediaArtifactSaveResult>;
}

interface AgentMediaArtifactFallbackGrant {
  artifactId: string;
  ownerWebContentsId: number;
  runId: string;
  sessionId: string;
}

function resolveOwnerUserId(ownerScope: AgentOwnerScope): number {
  const match = /^user:([1-9]\d*)$/u.exec(ownerScope.accountScope);
  const userId = Number(match?.[1]);
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error('Agent 缺少有效的账号环境');
  }
  return userId;
}

function normalizeCommittedMediaNode(
  value: unknown,
): Extract<AgentMediaArtifactUploadResult, { commitState: 'committed' }>['node'] {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  const id = Number(source.id);
  const rawName = String(source.name || '').trim().slice(0, 512);
  const rawExt = String(source.ext || '').trim().replace(/^\./u, '').slice(0, 32);
  const ext = /^[a-z0-9][a-z0-9_-]{0,31}$/iu.test(rawExt) ? rawExt : '';
  if (!Number.isSafeInteger(id) || id <= 0 || !rawName) {
    throw new Error('Agent 媒体产物上传提交回执无效');
  }
  const fullName = ext && !rawName.toLowerCase().endsWith(`.${ext.toLowerCase()}`)
    ? `${rawName}.${ext}`
    : rawName;
  return {
    ...(ext ? { ext } : {}),
    id,
    name: fullName,
  };
}

function normalizeMediaSourceUrl(input: unknown): string {
  const sourceUrl = String(input || '').trim();
  if (!sourceUrl || sourceUrl.length > 16 * 1024) throw new Error('媒体临时访问链接无效');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    throw new Error('媒体临时访问链接无效');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('媒体临时访问链接仅支持 HTTP(S)');
  }
  return sourceUrl;
}

export function createAgentMediaArtifacts(
  options: Pick<AgentOrchestratorOptions,
    'inspectMediaSource' | 'extractMediaAudio' | 'mediaArtifactStore' | 'mediaArtifactUploadManager' | 'saveMediaArtifactAs'>,
  toolBroker: Pick<AgentToolBroker, 'verifyRendererAccess' | 'claimRendererCapability' | 'markRendererExecutionCommitted'>,
  getActiveRun: (sessionId: string) => Pick<ActiveAgentRun, 'accessGuard'> | undefined,
) {
  const inspectMediaSource = options.inspectMediaSource || inspectAgentMediaSource;
  const extractMediaAudioSource = options.extractMediaAudio || extractAgentMediaAudio;
  const mediaArtifactStore = options.mediaArtifactStore || agentMediaArtifactStore;
  const mediaArtifactUploadManager = options.mediaArtifactUploadManager || (
    mediaArtifactStore.withOwnedFile
      ? createAgentMediaArtifactUploadManager({
          artifactStore: { withOwnedFile: mediaArtifactStore.withOwnedFile },
          controlPlane: createAgentMediaUploadControlPlane(),
        })
      : null
  );
  const saveMediaArtifactAs = options.saveMediaArtifactAs || saveAgentMediaArtifactAs;
  const activeMediaArtifactSaves = new Set<ActiveMediaArtifactSave>();
  const mediaArtifactFallbackGrants = new Map<string, AgentMediaArtifactFallbackGrant>();

  function clearMediaArtifactFallbackGrants(
    predicate: (grant: AgentMediaArtifactFallbackGrant) => boolean,
  ): void {
    mediaArtifactFallbackGrants.forEach((grant, executionId) => {
      if (predicate(grant)) mediaArtifactFallbackGrants.delete(executionId);
    });
  }

  async function waitForMediaArtifactSaves(predicate: (
    save: ActiveMediaArtifactSave,
  ) => boolean): Promise<void> {
    const tasks = Array.from(activeMediaArtifactSaves)
      .filter(predicate)
      .map(save => save.task);
    if (tasks.length > 0) await Promise.allSettled(tasks);
  }

  function touchExecution(ownerWebContentsId: number, input: AgentToolExecutionProgressRequest) {
    void Promise.resolve(mediaArtifactStore.touchExecution?.({
      executionId: String(input?.executionId || ''),
      ownerScope: input?.ownerScope,
      ownerWebContentsId,
      runId: String(input?.runId || ''),
      sessionId: String(input?.sessionId || ''),
    })).catch(() => undefined);
  }

  function releaseOwner(ownerWebContentsId: number) {
    clearMediaArtifactFallbackGrants(
      grant => grant.ownerWebContentsId === ownerWebContentsId,
    );
    void waitForMediaArtifactSaves(save => save.ownerWebContentsId === ownerWebContentsId)
      .then(() => mediaArtifactStore.releaseOwner(ownerWebContentsId))
      .catch(() => undefined);
  }

  function collectSaveOwners(owners: Set<number>) {
    activeMediaArtifactSaves.forEach(save => owners.add(save.ownerWebContentsId));
  }

  function waitForRunSaves(runId: string) {
    return waitForMediaArtifactSaves(save => save.runId === runId);
  }

  function releaseRun(runId: string) {
    clearMediaArtifactFallbackGrants(grant => grant.runId === runId);
    return mediaArtifactStore.releaseRun(runId).catch(() => undefined);
  }

  async function verifyMediaAccess(ownerWebContentsId: number, input: Omit<AgentToolExecutionCommit, 'result'>) {
    if (getActiveRun(input.sessionId)?.accessGuard) await toolBroker.verifyRendererAccess(ownerWebContentsId, input);
  }

  async function inspectMedia(
    ownerWebContentsId: number,
    input: AgentMediaInspectionRequest,
  ): Promise<AgentToolResult> {
    await verifyMediaAccess(ownerWebContentsId, input);
    const capability = toolBroker.claimRendererCapability(ownerWebContentsId, {
      capability: 'media.inspect.source',
      executionId: input?.executionId,
      libraryId: Number(input?.libraryId),
      ownerScope: input?.ownerScope,
      runId: input?.runId,
      sessionId: input?.sessionId,
    }, 'media.inspect');
    if (!capability.executionInput || typeof capability.executionInput !== 'object') {
      throw new Error('媒体检查执行参数无效');
    }
    const executionInput = capability.executionInput as Record<string, unknown>;
    const nodeId = Number(executionInput.nodeId);
    const fileName = String(executionInput.fileName || '').trim();
    const libraryId = Number(executionInput.libraryId);
    if (
      !Number.isFinite(nodeId)
      || nodeId <= 0
      || !fileName
      || libraryId !== Number(input.libraryId)
      || nodeId !== Number(input.nodeId)
      || fileName !== String(input.fileName || '').trim()
    ) {
      throw new Error('媒体检查目标与受权节点不匹配');
    }
    const sourceUrl = normalizeMediaSourceUrl(input.sourceUrl);
    return inspectMediaSource({
      fileName,
      ...(executionInput.mimeType ? { mimeType: String(executionInput.mimeType) } : {}),
      nodeId,
      sourceUrl,
    }, capability.signal);
  }

  async function extractMediaAudio(
    ownerWebContentsId: number,
    input: AgentMediaAudioExtractionRequest,
  ): Promise<AgentMediaAudioExtractionResult> {
    await verifyMediaAccess(ownerWebContentsId, input);
    const capability = toolBroker.claimRendererCapability(ownerWebContentsId, {
      capability: 'media.extractAudio.source',
      executionId: input?.executionId,
      libraryId: Number(input?.libraryId),
      ownerScope: input?.ownerScope,
      runId: input?.runId,
      sessionId: input?.sessionId,
    }, 'media.extractAudio');
    if (!capability.executionInput || typeof capability.executionInput !== 'object') {
      throw new Error('音频提取执行参数无效');
    }
    const executionInput = capability.executionInput as Record<string, unknown>;
    const nodeId = Number(executionInput.nodeId);
    const fileName = String(executionInput.sourceFileName || '').trim();
    const outputFileName = String(executionInput.outputFileName || '').trim();
    const outputFormat = normalizeAgentAudioOutputFormat({
      format: executionInput.outputFormat,
    });
    const libraryId = Number(executionInput.libraryId);
    if (
      !Number.isFinite(nodeId)
      || nodeId <= 0
      || !fileName
      || !outputFileName
      || libraryId !== Number(input.libraryId)
      || nodeId !== Number(input.nodeId)
      || fileName !== String(input.fileName || '').trim()
      || outputFileName !== String(input.outputFileName || '').trim()
      || outputFormat !== input.outputFormat
    ) {
      throw new Error('音频提取目标与受权节点不匹配');
    }
    return extractMediaAudioSource({
      nodeId,
      executionId: input.executionId,
      fileName,
      ...(executionInput.mimeType ? { mimeType: String(executionInput.mimeType) } : {}),
      outputFileName,
      outputFormat,
      ownerScope: normalizeAgentOwnerScope(input.ownerScope),
      ownerWebContentsId,
      runId: input.runId,
      sessionId: input.sessionId,
      sourceUrl: normalizeMediaSourceUrl(input.sourceUrl),
    }, capability.signal, capability.onProgress);
  }

  async function releaseMediaArtifact(
    ownerWebContentsId: number,
    input: AgentMediaArtifactReleaseRequest,
  ): Promise<boolean> {
    mediaArtifactFallbackGrants.delete(String(input?.executionId || ''));
    return mediaArtifactStore.release(String(input?.artifactId || ''), {
      executionId: String(input?.executionId || ''),
      ownerScope: normalizeAgentOwnerScope(input?.ownerScope),
      ownerWebContentsId,
      runId: String(input?.runId || ''),
      sessionId: String(input?.sessionId || ''),
    });
  }

  async function saveMediaArtifact(
    sender: WebContents,
    input: AgentMediaArtifactSaveRequest,
  ): Promise<AgentMediaArtifactSaveResult> {
    await verifyMediaAccess(sender.id, input);
    const purpose = input?.purpose === 'destination' || input?.purpose === 'upload_fallback'
      ? input.purpose
      : null;
    const capability = toolBroker.claimRendererCapability(sender.id, {
      capability: 'media.extractAudio.save-local',
      executionId: input?.executionId,
      libraryId: Number(input?.libraryId),
      ownerScope: input?.ownerScope,
      runId: input?.runId,
      sessionId: input?.sessionId,
    }, 'media.extractAudio');
    if (!purpose || !capability.executionInput || typeof capability.executionInput !== 'object') {
      throw new Error('本机保存执行参数无效');
    }
    const executionInput = capability.executionInput as Record<string, unknown>;
    const destination = String(executionInput.destination || '');
    const fallbackPolicy = String(executionInput.fallbackPolicy || '');
    const outputFileName = String(executionInput.outputFileName || '').trim();
    const preparedActionId = String(executionInput.preparedActionId || '').trim();
    const snapshotHash = String(executionInput.snapshotHash || '').trim();
    const purposeAllowed = purpose === 'destination'
      ? destination === 'local'
      : destination === 'library' && fallbackPolicy === 'prompt_local';
    if (
      !purposeAllowed
      || outputFileName !== String(input.defaultFileName || '').trim()
      || !preparedActionId
      || preparedActionId !== String(input.preparedActionId || '').trim()
      || !snapshotHash
      || snapshotHash !== String(input.snapshotHash || '').trim()
    ) {
      throw new Error('本机保存目标与冻结后的 Agent 动作不匹配');
    }
    if (purpose === 'upload_fallback') {
      const grant = mediaArtifactFallbackGrants.get(String(input.executionId || ''));
      if (
        !grant
        || grant.artifactId !== String(input.artifactId || '')
        || grant.ownerWebContentsId !== sender.id
        || grant.runId !== String(input.runId || '')
        || grant.sessionId !== String(input.sessionId || '')
      ) {
        throw new Error('资料库上传尚未明确进入可本机兜底状态');
      }
      mediaArtifactFallbackGrants.delete(String(input.executionId || ''));
    }
    const owner = {
      executionId: String(input.executionId || ''),
      ownerScope: normalizeAgentOwnerScope(input.ownerScope),
      ownerWebContentsId: sender.id,
      runId: String(input.runId || ''),
      sessionId: String(input.sessionId || ''),
    };
    if (!mediaArtifactStore.withOwnedFile) {
      throw new Error('当前运行时不支持 Agent 本机保存');
    }
    const task = mediaArtifactStore.withOwnedFile(
      String(input.artifactId || ''),
      owner,
      async ownedFile => saveMediaArtifactAs({
        artifact: ownedFile.artifact,
        copyArtifact: async (temporaryPath, signal) => {
          await pipeline(
            ownedFile.fileHandle.createReadStream({
              autoClose: false,
              end: ownedFile.artifact.sizeBytes - 1,
              start: 0,
            }),
            createWriteStream(temporaryPath, { flags: 'wx' }),
            { signal },
          );
          await ownedFile.verifyUnchanged();
        },
        defaultFileName: outputFileName,
        sender,
        signal: capability.signal,
      }),
    );
    const activeSave: ActiveMediaArtifactSave = {
      ownerWebContentsId: sender.id,
      runId: String(input.runId || ''),
      task,
    };
    activeMediaArtifactSaves.add(activeSave);
    try {
      return await task;
    } finally {
      activeMediaArtifactSaves.delete(activeSave);
    }
  }

  async function uploadMediaArtifact(
    sender: WebContents,
    input: AgentMediaArtifactUploadRequest,
  ): Promise<AgentMediaArtifactUploadResult> {
    await verifyMediaAccess(sender.id, input);
    if (!mediaArtifactUploadManager) {
      throw new Error('当前运行时不支持 Agent 媒体产物上传');
    }
    const ownerScope = normalizeAgentOwnerScope(input?.ownerScope);
    const capability = toolBroker.claimRendererCapability(sender.id, {
      capability: 'media.extractAudio.upload',
      executionId: input?.executionId,
      libraryId: Number(input?.libraryId),
      ownerScope,
      runId: input?.runId,
      sessionId: input?.sessionId,
    }, 'media.extractAudio');
    if (!capability.executionInput || typeof capability.executionInput !== 'object') {
      throw new Error('音频上传执行参数无效');
    }
    const executionInput = capability.executionInput as Record<string, unknown>;
    const destination = String(executionInput.destination || '');
    const outputFileName = String(executionInput.outputFileName || '').trim();
    const outputFormat = String(executionInput.outputFormat || '').trim().toLowerCase();
    const parentId = Number(executionInput.parentId);
    const storageProvider = String(executionInput.storageProvider || '').trim();
    const conflictPolicy = String(executionInput.conflictPolicy || '');
    if (
      destination !== 'library'
      || Number(executionInput.libraryId) !== Number(input.libraryId)
      || !outputFileName
      || !Number.isSafeInteger(parentId)
      || parentId <= 0
      || !storageProvider
      || conflictPolicy !== 'auto_rename'
      || !isAgentAudioOutputFormat(outputFormat)
    ) {
      throw new Error('音频上传目标与冻结后的 Agent 动作不匹配');
    }
    mediaArtifactFallbackGrants.delete(String(input.executionId || ''));
    const uploadResult = await mediaArtifactUploadManager.upload({
      artifactId: input.artifactId,
      credentials: input.credentials,
      expectedUserId: resolveOwnerUserId(ownerScope),
      beforeCommit: () => verifyMediaAccess(sender.id, input),
      onProgress: (uploadedBytes, totalBytes) => {
        if (capability.signal.aborted || totalBytes <= 0) return;
        const percent = Math.floor(65 + Math.max(0, Math.min(1, uploadedBytes / totalBytes)) * 33);
        capability.onProgress({
          message: `正在上传提取后的音频（${percent}%）`,
          percent,
        });
      },
      onSettlementStarted: capability.beginCriticalSettlement,
      owner: {
        executionId: input.executionId,
        ownerScope,
        ownerWebContentsId: sender.id,
        runId: input.runId,
        sessionId: input.sessionId,
      },
      signal: capability.signal,
      target: {
        conflictPolicy: 'auto_rename',
        contentType: AGENT_AUDIO_OUTPUT_MIME_TYPES[outputFormat],
        fileName: outputFileName,
        libraryId: Number(input.libraryId),
        parentId,
        storageProvider,
      },
    });
    if (uploadResult.commitState === 'uncommitted') {
      mediaArtifactFallbackGrants.set(input.executionId, {
        artifactId: input.artifactId,
        ownerWebContentsId: sender.id,
        runId: input.runId,
        sessionId: input.sessionId,
      });
      return uploadResult;
    }
    if (uploadResult.commitState === 'commit_unknown') return uploadResult;
    const node = normalizeCommittedMediaNode(uploadResult.node);
    toolBroker.markRendererExecutionCommitted(sender.id, {
      executionId: input.executionId,
      libraryId: Number(input.libraryId),
      ownerScope,
      result: {
        data: {
          ...(node.id ? { createdNodeId: node.id } : {}),
          destination: 'library',
          format: outputFormat,
          name: node.name,
          parentId,
          uploadCommitState: 'committed',
          verified: false,
        },
        message: `已提取并上传“${node.name}”，正在刷新目录`,
        ok: true,
      },
      runId: input.runId,
      sessionId: input.sessionId,
    });
    return { commitState: 'committed', node };
  }

  return {
    inspectMedia,
    extractMediaAudio,
    releaseMediaArtifact,
    saveMediaArtifact,
    uploadMediaArtifact,
    touchExecution,
    releaseOwner,
    collectSaveOwners,
    hasActiveSaves: () => activeMediaArtifactSaves.size > 0,
    waitForRunSaves,
    releaseRun,
  };
}

export type AgentMediaArtifacts = ReturnType<typeof createAgentMediaArtifacts>;
