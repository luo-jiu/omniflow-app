import type { AgentFileChangeStore } from '../agent-file-change-store';
import type {
  prepareAgentPluginRename,
  executeAgentPluginRename,
  prepareAgentPluginFileOutput,
  executeAgentPluginFileOutput,
  releaseAgentPluginOutputs,
  AgentPluginToolRequest,
} from '../agent-plugin-service';
import type { PluginToolRegistration } from '../../extensions/plugin-tool-catalog';
import type {
  AgentActionPreview,
  AgentAssistantItemSnapshot,
  AgentMemoryItem,
  AgentPreparedActionPublic,
  AgentToolActivitySnapshot,
  AgentToolResult,
} from '@/shared/agent/agent.types';
import type { AIServiceRuntimeConnection } from '../../aiServiceClientModel';
import type { aiServiceRunSessionRegistry } from '../../aiServiceRunSession';
import type { generateAgentSessionTitle } from '../agent-session-title';
import type { AgentLibraryAccessGuard } from '../agent-library-access';
import type { AgentContextManager } from '../agent-context-manager';
import type { AgentContextBudget } from '../agent-context-projection';
import type { AgentFileAuthorityBrokerRequestInput } from '../agent-file-authority-broker';
import type { AgentLibraryReadResult } from '../../../../src/shared/agent/agent-library-query';
import type { AgentModelMetadata } from '../agent-model-context';
import type { extractAgentMediaAudio } from '../agent-media-audio-extractor';
import type { AgentMediaArtifactStore } from '../agent-media-artifact-store';
import type { AgentMediaArtifactUploadManager } from '../agent-media-artifact-upload';
import type { saveAgentMediaArtifactAs } from '../agent-media-save-as';
import type { inspectAgentMediaSource } from '../agent-media-inspector';
import type { AgentMemoryStore } from '../agent-memory-store';
import type { AgentMemoryRetrievalInput } from '../agent-memory-retriever';
import type { AgentSessionStore } from '../agent-session-store';
import type { AgentToolBroker, AgentToolExecutionOutcome } from '../agent-tool-broker';
import type { AgentToolPrepareBroker } from '../agent-tool-prepare-broker';
import type { AgentToolMainPreparedCapability, AgentToolMainPreparationIdentity } from '../agent-tool-registry';
import type { AgentRuntimeProfile } from '../agent-ai-destination';
import type { AgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import type { AgentCapabilitySnapshot, AgentCapabilitySnapshotRequest } from '../capabilities/agent-capability.types';
import type { AgentShellLogReadRequest } from '../shell/agent-shell-log-store';
import type { AgentShellLogPageV1 } from '@/shared/agent/shell/agent-shell.types';

export interface ActiveAgentRun {
  accessGuard?: AgentLibraryAccessGuard;
  releaseAccess?: () => void;
  releaseRendering?: () => void;
  groupKey?: string;
  stoppedByUser?: boolean;
  task?: Promise<void>;
  readAssistantItem?: () => AgentAssistantItemSnapshot | undefined;
  controller: AbortController;
  ownerWebContentsId: number;
  runId: string;
}

export type AgentApprovalOutcome =
  | { activity: AgentToolActivitySnapshot; approvalId: string; approved: false }
  | {
      activity: AgentToolActivitySnapshot;
      approvalId: string;
      approved: true;
      execution?: Promise<AgentToolExecutionOutcome>;
      prepared?: AgentPreparedRuntime;
    };

export interface AgentPreparedRuntime {
  action: AgentPreparedActionPublic;
  approvalSemanticsHash: string;
  executionInput: unknown;
  mainPreparationCapability?: AgentToolMainPreparedCapability;
  mainPreparationIdentity?: AgentToolMainPreparationIdentity;
  permissionBehavior: 'allow' | 'ask';
  preparationMode: 'main' | 'renderer';
  preparedActionId: string;
  preview: AgentActionPreview;
  snapshotHash: string;
  stabilityHash: string;
}

export interface AgentOrchestratorOptions {
  keepOwnerRendering?: (ownerWebContentsId: number) => () => void;
  releasePluginOutputs?: typeof releaseAgentPluginOutputs;
  preparePluginFileOutput?: typeof prepareAgentPluginFileOutput;
  executePluginFileOutput?: typeof executeAgentPluginFileOutput;
  preparePluginRename?: typeof prepareAgentPluginRename;
  executePluginRename?: typeof executeAgentPluginRename;
  getPluginTools?: (reservedNames: readonly string[]) => readonly PluginToolRegistration[];
  executePluginTool?: (request: AgentPluginToolRequest) => Promise<AgentToolResult>;
  generateSessionTitle?: typeof generateAgentSessionTitle;
  attachmentBindings?: Pick<import('../agent-attachment-store').AgentAttachmentStore, 'resolve' | 'bind' | 'rollbackBinding'>;
  readLibraryMetadata?: (input: AgentFileAuthorityBrokerRequestInput) => Promise<AgentLibraryReadResult>;
  readLibraryText?: (input: AgentFileAuthorityBrokerRequestInput) => Promise<Uint8Array>;
  getModelMetadata?: (connection: AIServiceRuntimeConnection, model: string) => Promise<AgentModelMetadata | undefined>;
  getPermissionMode?: () => AgentRunCapabilitySnapshot['shellPermissionMode'];
  approvalTimeoutMs?: number;
  contextBudget?: Partial<AgentContextBudget>;
  contextManager?: AgentContextManager;
  extractMediaAudio?: typeof extractAgentMediaAudio;
  getRuntimeProfile?: (profileId: string) => AgentRuntimeProfile;
  getMemoryStore?: () => Promise<AgentMemoryStore>;
  getSessionStore?: () => Promise<AgentSessionStore>;
  getFileChangeStore?: () => Promise<AgentFileChangeStore>;
  inspectMediaSource?: typeof inspectAgentMediaSource;
  interactionTimeoutMs?: number;
  readShellLogPage?: (request: AgentShellLogReadRequest) => Promise<AgentShellLogPageV1>;
  mediaArtifactStore?: Pick<AgentMediaArtifactStore, 'release' | 'releaseOwner' | 'releaseRun'>
    & Partial<Pick<AgentMediaArtifactStore, 'touchExecution' | 'withOwnedFile'>>;
  mediaArtifactUploadManager?: AgentMediaArtifactUploadManager;
  resolveCapabilitySnapshot?: (
    input: AgentCapabilitySnapshotRequest,
  ) => Promise<AgentCapabilitySnapshot>;
  resolveContextBudget?: (input: {
    baseUrl: string;
    model: string;
    providerType: AIServiceRuntimeConnection['providerType'];
  }) => Partial<AgentContextBudget> | undefined;
  runSessionRegistry?: Pick<typeof aiServiceRunSessionRegistry, 'begin' | 'end'>;
  saveMediaArtifactAs?: typeof saveAgentMediaArtifactAs;
  retrieveMemories?: (input: AgentMemoryRetrievalInput) => Promise<AgentMemoryItem[]>;
  toolPrepareBroker?: AgentToolPrepareBroker;
  toolBroker?: AgentToolBroker;
}

export interface AgentApprovalPreparation {
  current: AgentPreparedRuntime;
  finalize: (
    requestedAction?: AgentPreparedActionPublic,
    preparedActionId?: string,
  ) => Promise<AgentPreparedRuntime>;
}
