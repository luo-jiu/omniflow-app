import {
  AGENT_SHELL_PREPARED_ACTION_VERSION,
  AGENT_SHELL_RUN_TOOL_NAME,
  type AgentShellPreparedActionPublicV1,
} from './shell/agent-shell.types';
import type {
  ComputerElementOperation,
  ComputerScrollDirection,
  ComputerScrollUnit,
  ComputerTextMode,
} from '../computer-use/computer-use-contract';
import type { WindowInputOperation, WindowInputPoint, WindowInputShortcut } from '../computer-use/window-input-contract';
import type { WindowMenuOperation } from '../computer-use/window-menu-contract';

export {
  AGENT_SHELL_PREPARED_ACTION_VERSION,
  AGENT_SHELL_RUN_TOOL_NAME,
  type AgentShellPreparedActionPublicV1,
} from './shell/agent-shell.types';

export type AgentMessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type AgentToolRisk = 'read' | 'write' | 'destructive' | 'external';

export type AgentToolDisplayGroupKind = 'resource-read' | 'internal-operation';

export type AgentToolDisplayOperationKind = 'list' | 'stat' | 'read' | 'search';

export interface AgentToolDisplayMetadata {
  groupKind: AgentToolDisplayGroupKind;
  operationKind: AgentToolDisplayOperationKind;
}

export interface AgentToolRendererMetadata {
  /** Main-owned display provenance only; never an execution or attachment grant. */
  builtinComputerTool?: 'windows' | 'observe' | 'click' | 'setText' | 'scroll' | 'input' | 'menu';
  groupKind?: AgentToolDisplayGroupKind;
  kind: 'business' | 'control';
  operationKind?: AgentToolDisplayOperationKind;
  risk: AgentToolRisk;
}

export type AgentToolPermissionBehavior = 'allow' | 'ask' | 'deny';

export type AgentToolActivityStatus =
  | 'preparing'
  | 'awaiting_approval'
  | 'awaiting_interaction'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export type AgentToolApprovalStatus =
  | 'pending'
  | 'approved'
  | 'denied'
  | 'expired'
  | 'cancelled'
  | 'interrupted';

export type AgentReasoningEffort = import('../ai-model-catalog').AIServiceReasoningEffort;

export type AgentRunStatus =
  | 'preparing'
  | 'awaiting_approval'
  | 'awaiting_interaction'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface AgentRunPlanStepSnapshot {
  expectedToolName: string;
  id: string;
  ordinal: number;
  title: string;
}

export interface AgentRunPlanSnapshot {
  createdAt: string;
  steps: AgentRunPlanStepSnapshot[];
  title?: string;
  version: 1;
}

export type AgentRunLivePhase =
  | { kind: 'thinking' | 'compaction' | 'tool-preparation' | 'tool-call' | 'tool-result' | 'hidden' | 'review' }
  | { kind: 'reconnecting'; attempt: number; maximum: number };

export interface AgentRunSnapshot {
  libraryAccess?: import('./agent-session-management').AgentLibraryAccessSnapshot;
  resumesRunId?: string;
  contextUsage?: import('./agent-context-usage').AgentContextUsageSnapshot;
  capabilityIdentity?: string;
  createdAt: string;
  currentStep?: string;
  livePhase?: AgentRunLivePhase;
  error?: string;
  finishedAt?: string;
  id: string;
  model: string;
  plan?: AgentRunPlanSnapshot;
  profileId: string;
  reasoningEffort: AgentReasoningEffort;
  requestedReasoningEffort?: AgentReasoningEffort;
  /** Requested and normalized request intent; not proof of the provider's actual serving tier. */
  requestedFastMode?: boolean;
  fastMode?: boolean;
  revision: number;
  sessionId: string;
  skillCatalogRevision?: number;
  status: AgentRunStatus;
  toolCatalogRevision?: number;
  updatedAt: string;
  userPrompt: string;
}

export interface AgentOwnerScope {
  accountScope: string;
  backendScope: string;
}

export type AgentMemoryKind = 'preference' | 'project' | 'reference';

export type AgentMemoryScope = 'global' | 'library';

export interface AgentMemoryProposal {
  application: string;
  content: string;
  kind: AgentMemoryKind;
  reason: string;
  scope: AgentMemoryScope;
  title: string;
}

export interface AgentMemoryItem extends AgentMemoryProposal {
  createdAt: string;
  id: string;
  libraryId?: number;
  revision: number;
  sourceRunId?: string;
  sourceSessionId?: string;
  updatedAt: string;
}

export interface AgentMemoryCursor {
  id: string;
  updatedAt: string;
}

export interface AgentMemoryPage {
  memories: AgentMemoryItem[];
  nextCursor?: AgentMemoryCursor;
  total: number;
}

export interface AgentMemoryUpdateRequest {
  application: string;
  content: string;
  id: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  reason: string;
  revision: number;
  title: string;
}

export interface AgentMemoryDeleteRequest {
  id: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  revision: number;
}

export interface AgentAppContext {
  activeToolId?: string;
  currentDirectory?: {
    id: number;
    name: string;
  };
  libraryId?: number;
  platform: 'darwin' | 'win32' | 'linux' | 'unknown';
  selectedNodeIds: number[];
}

export type AgentAssistantPhase = 'unknown' | 'commentary' | 'final';

export type AgentAssistantStatus =
  | 'streaming'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'interrupted';

export interface AgentAssistantItemState {
  finishedAt?: string;
  phase: AgentAssistantPhase;
  revision: number;
  status: AgentAssistantStatus;
  turnOrdinal: number;
  updatedAt: string;
}

interface AgentMessageBase {
  attachments?: import('./agent-attachments').AgentAttachment[];
  content: string;
  createdAt: string;
  id: string;
  runId?: string;
  sessionId: string;
  toolCallId?: string;
  toolName?: string;
}

export type AgentNonAssistantMessage = AgentMessageBase & {
  assistantItem?: never;
  role: Exclude<AgentMessageRole, 'assistant'>;
};

export type AgentAssistantItemSnapshot = AgentMessageBase & {
  assistantItem: AgentAssistantItemState;
  role: 'assistant';
  runId: string;
};

export type AgentMessage =
  | AgentNonAssistantMessage
  | AgentAssistantItemSnapshot;

export type AgentConversationMessage =
  | (AgentNonAssistantMessage & { role: 'user' })
  | AgentAssistantItemSnapshot;

export function isAgentAssistantItem(
  message: AgentMessage,
): message is AgentAssistantItemSnapshot {
  return message.role === 'assistant' && message.assistantItem !== undefined;
}

export function isAgentConversationMessage(
  message: AgentMessage,
): message is AgentConversationMessage {
  if (message.role === 'user') return true;
  if (message.role !== 'assistant') return false;
  return message.assistantItem.phase === 'final'
    && message.assistantItem.status === 'completed';
}

export interface AgentChatRequest {
  fastMode?: boolean;
  groupId?: string | null;
  permissionMode?: import('./agent-session-management').AgentSessionPermissionMode;
  resumeRunId?: string;
  attachmentIds?: string[];
  appContext: AgentAppContext;
  model: string;
  ownerScope: AgentOwnerScope;
  perception?: AgentPerceptionSnapshot;
  profileId: string;
  reasoningEffort?: AgentReasoningEffort;
  sessionId?: string;
  userPrompt: string;
}

export interface AgentChatStartResult {
  session?: AgentSessionSummary;
  runId: string;
  sessionId: string;
}

export interface AgentDirectoryEntry extends Partial<import('./agent-node-config').AgentNodeConfig> {
  storage?: {
    providerAlias: string;
    providerLabel?: string;
    availability: 'available' | 'unavailable' | 'unknown';
    observedAt?: string;
  };
  ext?: string;
  fileSize?: number;
  id: number;
  mimeType?: string;
  name: string;
  type: 'dir' | 'file';
  updatedAt?: string;
}

export interface AgentPerceptionSnapshot {
  knownNodes?: import('./agent-library-query').AgentLibraryNode[];
  currentDirectory?: Partial<import('./agent-node-config').AgentNodeConfig> & {
    entryCount: number;
    truncated?: boolean;
    entries: AgentDirectoryEntry[];
    id: number;
    name: string;
  };
  selectedNodes: AgentDirectoryEntry[];
  collectedAt: string;
}

export interface AgentToolCallSnapshot {
  id: string;
  input: unknown;
  name: string;
}

export type AgentApprovalDetailKind = 'source-file' | 'target-folder';

export interface AgentActionPreview {
  description: string;
  details?: readonly Readonly<{
    kind?: AgentApprovalDetailKind;
    label: string;
    value: string;
  }>[];
  risk: AgentToolRisk;
  title: string;
}

export type AgentPreparedDestination = 'library' | 'local';

export type AgentPreparedFallbackPolicy = 'prompt_local' | 'none';

export const AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND = 'media.extractAudio' as const;

export const AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_FILE_STAGE_PREPARED_ACTION_KIND = 'file.stage' as const;

export const AGENT_FILE_STAGE_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_FILE_PUBLISH_PREPARED_ACTION_KIND = 'file.publish' as const;

export const AGENT_FILE_PUBLISH_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_FILE_UPLOAD_PREPARED_ACTION_KIND = 'file.upload' as const;

export const AGENT_FILE_UPLOAD_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND = 'plugin.rename' as const;

export const AGENT_PLUGIN_RENAME_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND = 'plugin.file-output' as const;
export const AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_KIND = 'computer.observe' as const;
export const AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION_V2 = 2 as const;
export const AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND = 'computer.click' as const;
export const AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V2 = 2 as const;
export const AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V3 = 3 as const;
export const AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_KIND = 'computer.windows' as const;
export const AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_KIND = 'computer.setText' as const;
export const AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_SCROLL_PREPARED_ACTION_KIND = 'computer.scroll' as const;
export const AGENT_COMPUTER_SCROLL_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_INPUT_PREPARED_ACTION_KIND = 'computer.input' as const;
export const AGENT_COMPUTER_INPUT_PREPARED_ACTION_VERSION = 1 as const;
export const AGENT_COMPUTER_MENU_PREPARED_ACTION_KIND = 'computer.menu' as const;
export const AGENT_COMPUTER_MENU_PREPARED_ACTION_VERSION = 1 as const;

export const AGENT_PREPARED_ACTION_PUBLIC_IDENTITIES = [{
  kind: AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND,
  version: AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_SHELL_RUN_TOOL_NAME,
  version: AGENT_SHELL_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_FILE_STAGE_PREPARED_ACTION_KIND,
  version: AGENT_FILE_STAGE_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_FILE_PUBLISH_PREPARED_ACTION_KIND,
  version: AGENT_FILE_PUBLISH_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_FILE_UPLOAD_PREPARED_ACTION_KIND,
  version: AGENT_FILE_UPLOAD_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND,
  version: AGENT_PLUGIN_RENAME_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND,
  version: AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION_V2,
}, {
  kind: AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V2,
}, {
  kind: AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V3,
}, {
  kind: AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_SCROLL_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_SCROLL_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_INPUT_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_INPUT_PREPARED_ACTION_VERSION,
}, {
  kind: AGENT_COMPUTER_MENU_PREPARED_ACTION_KIND,
  version: AGENT_COMPUTER_MENU_PREPARED_ACTION_VERSION,
}] as const;

export interface AgentComputerWindowsPreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_WINDOWS_PREPARED_ACTION_VERSION;
  libraryId: number;
  query?: string;
  application?: string;
}

export interface AgentComputerObservePreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION;
  libraryId: number;
  displayId: string;
  displayLabel: string;
}

export interface AgentComputerClickPreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION;
  libraryId: number;
  displayId: string;
  displayLabel: string;
  observationId: string;
  screenshotWidth: number;
  screenshotHeight: number;
  x: number;
  y: number;
  button: 'left' | 'right';
  clickCount: 1 | 2;
}

export type AgentComputerObservationMode = 'ax' | 'screenshot' | 'both';

export interface AgentComputerObservePreparedActionPublicV2 {
  kind: typeof AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_OBSERVE_PREPARED_ACTION_VERSION_V2;
  libraryId: number;
  /** Opaque main-owned target identity; never a native PID or window handle. */
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  /** Absent on historical actions, which retain combined screenshot and AX observation. */
  mode?: AgentComputerObservationMode;
  /** Explicit Run-scoped operation grant; absent only on historical actions. */
  operations?: ComputerElementOperation[];
  /** Separately approved directed window input; historical actions never grant it implicitly. */
  inputOperations?: WindowInputOperation[];
  /** Associated native menus are observed only through this explicit scope. */
  scope?: 'menu';
  /** Historical window shares never grant menu operations implicitly. */
  menuOperations?: WindowMenuOperation[];
}

export interface AgentComputerClickPreparedActionPublicV2 {
  kind: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V2;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
  /** Main-issued reference bound to this observation; execution revalidates its private AX candidate. */
  elementId?: string;
  screenshotWidth: number;
  screenshotHeight: number;
  x: number;
  y: number;
  button: 'left';
  clickCount: 1;
}

/** Semantic click; its identity does not depend on a captured image or image coordinates. */
export interface AgentComputerClickPreparedActionPublicV3 {
  kind: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_CLICK_PREPARED_ACTION_VERSION_V3;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
  elementId: string;
  button: 'left';
  clickCount: 1;
}

export interface AgentComputerSetTextPreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_SET_TEXT_PREPARED_ACTION_VERSION;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
  elementId: string;
  mode: ComputerTextMode;
  /** Unicode scalar count; the exact body exists only in the sealed main binding. */
  textLength: number;
  textBytes: number;
}

export interface AgentComputerScrollPreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_SCROLL_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_SCROLL_PREPARED_ACTION_VERSION;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
  elementId: string;
  direction: ComputerScrollDirection;
  /** fraction moves 10% of the confirmed AX numeric range; it is not a page or viewport fraction. */
  unit: ComputerScrollUnit;
}

/** Public menu action; native menu windows and AX paths stay in the sealed main binding. */
export interface AgentComputerMenuPreparedActionPublicV1 {
  kind: typeof AGENT_COMPUTER_MENU_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_MENU_PREPARED_ACTION_VERSION;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
  elementId: string;
  elementLabel: string;
  operation: WindowMenuOperation;
}

/** Directed input in one frozen window; pixel points belong to its bound screenshot observation. */
export type AgentComputerInputPreparedActionPublicV1 = {
  kind: typeof AGENT_COMPUTER_INPUT_PREPARED_ACTION_KIND;
  version: typeof AGENT_COMPUTER_INPUT_PREPARED_ACTION_VERSION;
  libraryId: number;
  targetId: string;
  applicationLabel: string;
  windowLabel: string;
  observationId: string;
} & (
  | { operation: 'shortcut'; shortcut: WindowInputShortcut }
  | { operation: 'click' | 'rightClick' | 'doubleClick'; point: WindowInputPoint }
  | { operation: 'drag'; point: WindowInputPoint; endPoint: WindowInputPoint; durationMs: number }
  | { operation: 'scroll'; point: WindowInputPoint; deltaX: number; deltaY: number }
  | { operation: 'typeText'; textLength: number; textBytes: number }
);

export type AgentComputerPrivateTextPreparedAction = AgentComputerSetTextPreparedActionPublicV1
  | Extract<AgentComputerInputPreparedActionPublicV1, { operation: 'typeText' }>;

export interface AgentPluginRenamePreparedActionPublicV1 {
  kind: typeof AGENT_PLUGIN_RENAME_PREPARED_ACTION_KIND;
  version: typeof AGENT_PLUGIN_RENAME_PREPARED_ACTION_VERSION;
  libraryId: number;
  operationId: string;
  pluginId: string;
  pluginVersion: string;
  packageFingerprint: string;
  items: Array<{ nodeId: number; parentId: number; oldName: string; newName: string }>;
}

export interface AgentPluginFileOutputPreparedActionPublicV1 {
  kind: typeof AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_KIND;
  version: typeof AGENT_PLUGIN_FILE_OUTPUT_PREPARED_ACTION_VERSION;
  libraryId: number;
  operationId: string;
  pluginId: string;
  pluginVersion: string;
  packageFingerprint: string;
  sourceNodeId: number;
  parentId: number;
  fileName: string;
  providerId: string;
  mediaType: 'text/csv' | 'application/json';
  sizeBytes: number;
  sha256: string;
}

export const AGENT_AUDIO_OUTPUT_FORMATS = Object.freeze(['m4a', 'mp3', 'wav'] as const);
export type AgentMediaExtractAudioOutputFormat = typeof AGENT_AUDIO_OUTPUT_FORMATS[number];
export const DEFAULT_AGENT_AUDIO_OUTPUT_FORMAT = 'm4a' satisfies AgentMediaExtractAudioOutputFormat;
export const AGENT_AUDIO_OUTPUT_MIME_TYPES = Object.freeze({
  m4a: 'audio/mp4',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
} satisfies Record<AgentMediaExtractAudioOutputFormat, `audio/${string}`>);

export function isAgentAudioOutputFormat(value: unknown): value is AgentMediaExtractAudioOutputFormat {
  return AGENT_AUDIO_OUTPUT_FORMATS.some(format => format === value);
}

export interface AgentMediaExtractAudioPreparedActionPublicV1 {
  conflictPolicy: 'auto_rename' | 'error' | 'replace';
  destination: AgentPreparedDestination;
  fallbackPolicy: AgentPreparedFallbackPolicy;
  kind: typeof AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_KIND;
  libraryId: number;
  outputFileName: string;
  outputFormat: AgentMediaExtractAudioOutputFormat;
  parentId?: number;
  sourceNodeId: number;
  targetLabel: string;
  version: typeof AGENT_MEDIA_EXTRACT_AUDIO_PREPARED_ACTION_VERSION;
}

export type AgentFileStagePreparedActionPublicV1 = {
  kind: typeof AGENT_FILE_STAGE_PREPARED_ACTION_KIND;
  targetLabel: string;
  version: typeof AGENT_FILE_STAGE_PREPARED_ACTION_VERSION;
} & (
  | { sourceKind: 'local-picker' }
  | {
      sourceDisplayName: string;
      sourceIdentity: string;
      sourceKind: 'local-path';
      sourcePath: string;
      sourceSizeBytes: number;
    }
  | {
      libraryId: number;
      sourceDisplayName: string;
      sourceIdentity: string;
      sourceKind: 'library-node';
      sourceNodeId: number;
      sourceSizeBytes: number;
    }
);

export interface AgentFileUploadPreparedActionPublicV1 {
  conflictPolicy: 'fail' | 'rename';
  kind: typeof AGENT_FILE_UPLOAD_PREPARED_ACTION_KIND;
  libraryId: number;
  outputFileName: string;
  parentId: number;
  providerId: string;
  sourceDisplayName: string;
  sourceIdentity: string;
  sourceKind: 'local-path';
  sourcePath: string;
  sourceSizeBytes: number;
  targetLabel: string;
  version: typeof AGENT_FILE_UPLOAD_PREPARED_ACTION_VERSION;
}

export type AgentFilePublishPreparedActionPublicV1 = {
  contentHash: string;
  displayName: string;
  kind: typeof AGENT_FILE_PUBLISH_PREPARED_ACTION_KIND;
  sizeBytes: number;
  sourcePath: string;
  suggestedFileName: string;
  targetLabel: string;
  version: typeof AGENT_FILE_PUBLISH_PREPARED_ACTION_VERSION;
} & (
  | { destinationKind: 'local-save-as' }
  | {
      conflictPolicy: 'fail' | 'rename';
      destinationKind: 'library';
      libraryId: number;
      parentId: number;
      providerId: string;
    }
);

export interface AgentFileAuthorityNodeSnapshotV1 {
  ext?: string;
  fileSize: number;
  id: number;
  libraryId: number;
  mimeType?: string;
  name: string;
  parentId: number;
  storageKey?: string;
  storageProvider?: string;
  type: 'dir' | 'file';
  updatedAt?: string;
  version: 1;
}

interface AgentFileAuthorityRequestBaseV1 {
  authorityId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
  toolRunId: string;
  version: 1;
}

export type AgentFileAuthorityRequestV1 = AgentFileAuthorityRequestBaseV1 & (
  | {
      operation: 'query-library-metadata';
      query: import('./agent-library-query').AgentLibraryQuery;
    }
  | {
      includeDownloadUrl: boolean;
      nodeId: number;
      operation: 'stage-library-node';
    }
  | {
      directoryPath: string;
      operation: 'resolve-library-directory';
    }
  | {
      operation: 'rename-library-files';
      nodeIds: number[];
      includeCredentials: boolean;
    }
  | {
      contentType?: string;
      fileName: string;
      fileSize: number;
      includeCredentials: boolean;
      operation: 'publish-library-file';
      parentId: number;
      providerId?: string;
    }
);

export type AgentFileAuthorityResultV1 =
  | {
      operation: 'query-library-metadata';
      data: import('./agent-library-query').AgentLibraryReadResult;
      version: 1;
    }
  | {
      downloadUrl?: string;
      node: AgentFileAuthorityNodeSnapshotV1;
      operation: 'stage-library-node';
      version: 1;
    }
  | {
      operation: 'resolve-library-directory';
      parent: AgentFileAuthorityNodeSnapshotV1;
      version: 1;
    }
  | {
      operation: 'rename-library-files';
      nodes: AgentFileAuthorityNodeSnapshotV1[];
      credentials?: { token: string; username: string };
      version: 1;
    }
  | {
      credentials?: { token: string; username: string };
      parent: AgentFileAuthorityNodeSnapshotV1;
      providerId: string;
      providerLabel: string;
      operation: 'publish-library-file';
      version: 1;
    };

export interface AgentFileAuthorityCompletionV1 {
  authorityId: string;
  error?: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  result?: AgentFileAuthorityResultV1;
  runId: string;
  sessionId: string;
  toolRunId: string;
  version: 1;
}

export type AgentPreparedActionPublic =
  | AgentComputerMenuPreparedActionPublicV1
  | AgentComputerInputPreparedActionPublicV1
  | AgentComputerWindowsPreparedActionPublicV1
  | AgentComputerSetTextPreparedActionPublicV1
  | AgentComputerScrollPreparedActionPublicV1
  | AgentComputerObservePreparedActionPublicV2
  | AgentComputerClickPreparedActionPublicV2
  | AgentComputerClickPreparedActionPublicV3
  | AgentComputerObservePreparedActionPublicV1
  | AgentComputerClickPreparedActionPublicV1
  | AgentPluginRenamePreparedActionPublicV1
  | AgentPluginFileOutputPreparedActionPublicV1
  | AgentFilePublishPreparedActionPublicV1
  | AgentFileStagePreparedActionPublicV1
  | AgentFileUploadPreparedActionPublicV1
  | AgentMediaExtractAudioPreparedActionPublicV1
  | AgentShellPreparedActionPublicV1;

export interface AgentToolPreparationSnapshot {
  action: AgentPreparedActionPublic;
  preparedActionId: string;
  snapshotHash: string;
}

export interface AgentToolApprovalSnapshot {
  approvalId: string;
  call: AgentToolCallSnapshot;
  preparation?: AgentToolPreparationSnapshot;
  preview: AgentActionPreview;
  runId: string;
  sessionId: string;
}

export interface AgentToolActivityApproval {
  approvalId: string;
  decidedAt?: string;
  preview: AgentActionPreview;
  status: AgentToolApprovalStatus;
}

export type AgentInteractionStatus =
  | 'pending'
  | 'submitted'
  | 'expired'
  | 'cancelled'
  | 'interrupted';

export interface AgentInteractionOption {
  description?: string;
  id: string;
  label: string;
}

export interface AgentInteractionField {
  id: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  type: 'text' | 'number' | 'boolean' | 'select';
  values?: Array<{ id: string; label: string }>;
}

export type AgentInteractionRequest =
  | {
      kind: 'choice';
      multiple?: boolean;
      options: AgentInteractionOption[];
      prompt: string;
      submitLabel?: string;
      title?: string;
    }
  | {
      fields: AgentInteractionField[];
      kind: 'form';
      prompt: string;
      submitLabel?: string;
      title?: string;
    };

export type AgentInteractionValue = string | number | boolean;

export type AgentInteractionResponse =
  | {
      kind: 'choice';
      selectedOptionIds: string[];
    }
  | {
      kind: 'form';
      values: Record<string, AgentInteractionValue>;
    };

export interface AgentToolActivityInteraction {
  decidedAt?: string;
  interactionId: string;
  request: AgentInteractionRequest;
  response?: AgentInteractionResponse;
  status: AgentInteractionStatus;
}

/** Host-authored package identity captured before Tool execution; never an authorization grant. */
export interface AgentPluginToolSource {
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly packageFingerprint: string;
  readonly toolId: string;
  readonly registrationId: string;
}

export interface AgentToolActivitySnapshot {
  approval?: AgentToolActivityApproval;
  call: AgentToolCallSnapshot;
  createdAt: string;
  finishedAt?: string;
  id: string;
  interaction?: AgentToolActivityInteraction;
  ordinal: number;
  permissionBehavior: AgentToolPermissionBehavior;
  planStepId?: string;
  readonly pluginSource?: AgentPluginToolSource;
  preparation?: AgentToolPreparationSnapshot;
  progress?: AgentToolProgress;
  progressUpdatedAt?: string;
  revision: number;
  result?: AgentToolResult;
  runId: string;
  sessionId: string;
  status: AgentToolActivityStatus;
  toolMetadata?: AgentToolRendererMetadata;
}

export interface AgentPluginOperationReconcileRequest {
  ownerScope: AgentOwnerScope;
  libraryId: number;
  sessionId: string;
  toolRunId: string;
  expectedRevision: number;
  credentials: { token: string; username: string };
}

export interface AgentInteractionSubmissionRequest {
  interactionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  response: AgentInteractionResponse;
  runId: string;
  sessionId: string;
}

export interface AgentInteractionSubmissionResult {
  activity: AgentToolActivitySnapshot;
  accepted: true;
}

export interface AgentToolApprovalDecisionRequest {
  approvalId: string;
  approved: boolean;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  preparedAction?: AgentPreparedActionPublic;
  preparedActionId?: string;
  runId: string;
  sessionId: string;
}

export interface AgentToolPrepareRequest {
  appContext: AgentAppContext;
  callId: string;
  input: unknown;
  inputHash: string;
  ownerScope: AgentOwnerScope;
  prepareId: string;
  runId: string;
  sessionId: string;
  toolRunId: string;
  toolName: string;
}

export interface AgentToolPrepareCompletion {
  callId: string;
  inputHash: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  prepareId: string;
  result: unknown;
  runId: string;
  sessionId: string;
  toolRunId: string;
}

export interface AgentToolExecutionRequest {
  requireAccessCheck?: boolean;
  appContext: AgentAppContext;
  executionId: string;
  input: unknown;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
  toolName: string;
}

export interface AgentMediaInspectionRequest {
  executionId: string;
  fileName: string;
  libraryId: number;
  mimeType?: string;
  nodeId: number;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
  sourceUrl: string;
}

export interface AgentMediaAudioExtractionRequest {
  executionId: string;
  fileName: string;
  libraryId: number;
  mimeType?: string;
  nodeId: number;
  outputFileName: string;
  outputFormat: AgentMediaExtractAudioOutputFormat;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
  sourceUrl: string;
}

export interface AgentMediaAudioExtractionResult {
  artifactId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AgentMediaArtifactUploadRequest {
  artifactId: string;
  credentials: {
    token: string;
    username: string;
  };
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
}

export type AgentMediaArtifactUploadResult =
  | {
      operationId?: string;
      commitState: 'committed';
      node: {
        ext?: string;
        id: number;
        name: string;
      };
    }
  | {
      operationId?: string;
      commitState: 'uncommitted';
    }
  | {
      operationId?: string;
      commitState: 'commit_unknown';
    };

export interface AgentMediaArtifactReleaseRequest {
  artifactId: string;
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  runId: string;
  sessionId: string;
}

export interface AgentMediaArtifactSaveRequest {
  artifactId: string;
  defaultFileName: string;
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  preparedActionId: string;
  purpose: 'destination' | 'upload_fallback';
  runId: string;
  sessionId: string;
  snapshotHash: string;
}

export type AgentMediaArtifactSaveResult =
  | { canceled: true }
  | { canceled: false; fileName: string };

export type AgentToolApprovalDecisionResult =
  | { approved: false; reapprovalRequired?: false }
  | { approved: false; reapprovalRequired: true }
  | { approved: true; execution?: AgentToolExecutionRequest };

export interface AgentToolExecutionCompletion {
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  perception?: AgentPerceptionSnapshot;
  result: AgentToolResult;
  runId: string;
  sessionId: string;
}

export interface AgentToolExecutionCommit {
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  result: AgentToolResult;
  runId: string;
  sessionId: string;
}

export interface AgentToolAccessCheck extends Omit<AgentToolExecutionCommit, 'result'> {
  // 批次开始时校验整批，逐项提交时只接受主进程原请求中的索引。
  batchIndex?: number;
}

export interface AgentToolExecutionProgressRequest {
  phase?: 'committing';
  executionId: string;
  libraryId: number;
  ownerScope: AgentOwnerScope;
  progress: AgentToolProgress;
  runId: string;
  sessionId: string;
}

export type AgentChatStreamEvent =
  | { run: AgentRunSnapshot; runId: string; sessionId: string; type: 'started' }
  | { run: AgentRunSnapshot; runId: string; sessionId: string; type: 'run-updated' }
  | {
      item: AgentAssistantItemSnapshot;
      runId: string;
      sessionId: string;
      type: 'assistant-item-started';
    }
  | {
      delta: string;
      itemId: string;
      offset: number;
      runId: string;
      sessionId: string;
      type: 'assistant-item-delta';
    }
  | {
      item: AgentAssistantItemSnapshot;
      runId: string;
      sessionId: string;
      type: 'assistant-item-finished';
    }
  | {
      activity?: AgentToolActivitySnapshot;
      call: AgentToolCallSnapshot;
      runId: string;
      sessionId: string;
      type: 'tool-started';
    }
  | {
      activity?: AgentToolActivitySnapshot;
      callId: string;
      progress: AgentToolProgress;
      runId: string;
      sessionId: string;
      type: 'tool-progress';
    }
  | {
      preparation: AgentToolPrepareRequest;
      runId: string;
      sessionId: string;
      type: 'tool-prepare-requested';
    }
  | {
      prepareId: string;
      runId: string;
      sessionId: string;
      type: 'tool-prepare-cancelled';
    }
  | {
      execution: AgentToolExecutionRequest;
      runId: string;
      sessionId: string;
      type: 'tool-execution-requested';
    }
  | {
      executionId: string;
      runId: string;
      sessionId: string;
      type: 'tool-execution-cancelled';
    }
  | {
      activity?: AgentToolActivitySnapshot;
      approval: AgentToolApprovalSnapshot;
      runId: string;
      sessionId: string;
      type: 'tool-approval-required';
    }
  | {
      activity?: AgentToolActivitySnapshot;
      approvalId: string;
      approved: boolean;
      runId: string;
      sessionId: string;
      type: 'tool-approval-resolved';
    }
  | {
      activity: AgentToolActivitySnapshot;
      interactionId: string;
      runId: string;
      sessionId: string;
      type: 'tool-interaction-required';
    }
  | {
      activity: AgentToolActivitySnapshot;
      interactionId: string;
      runId: string;
      sessionId: string;
      type: 'tool-interaction-resolved';
    }
  | {
      activity?: AgentToolActivitySnapshot;
      call: AgentToolCallSnapshot;
      result: AgentToolResult;
      runId: string;
      sessionId: string;
      type: 'tool-completed';
    }
  | {
      runId: string;
      sessionId: string;
      type: 'session-title-updated';
      ownerScope: AgentOwnerScope;
      libraryId: number;
    }
  | {
      messages?: AgentMessage[];
      run?: AgentRunSnapshot;
      runId: string;
      sessionId: string;
      toolActivities?: AgentToolActivitySnapshot[];
      type: 'completed';
    }
  | {
      messages?: AgentMessage[];
      run?: AgentRunSnapshot;
      runId: string;
      sessionId: string;
      toolActivities?: AgentToolActivitySnapshot[];
      type: 'cancelled';
    }
  | {
      message: string;
      messages?: AgentMessage[];
      run?: AgentRunSnapshot;
      runId: string;
      sessionId: string;
      toolActivities?: AgentToolActivitySnapshot[];
      type: 'error';
    };

export interface AgentSessionCursor {
  id: string;
  updatedAt: string;
}

export interface AgentSessionPage {
  nextCursor?: AgentSessionCursor;
  sessions: AgentSessionSummary[];
  total: number;
}

export interface AgentSessionSummary {
  groupId?: string | null;
  permissionMode?: import('./agent-session-management').AgentSessionPermissionMode;
  archivedAt?: string;
  revision?: number;
  createdAt: string;
  id: string;
  lastMessagePreview: string;
  lastRunStatus?: AgentRunStatus;
  libraryId: number;
  messageCount: number;
  title: string;
  updatedAt: string;
}

export interface AgentSessionSnapshot extends AgentSessionSummary {
  messages: AgentMessage[];
  runs: AgentRunSnapshot[];
  toolActivities: AgentToolActivitySnapshot[];
}

export interface AgentToolProgress {
  message: string;
  percent?: number;
}

export interface AgentToolResult {
  data?: unknown;
  message?: string;
  ok: boolean;
}

export type AgentArtifactKind =
  | 'audio'
  | 'directory'
  | 'file'
  | 'image'
  | 'other'
  | 'subtitle'
  | 'video';

export interface AgentArtifactReference {
  id: string;
  kind: AgentArtifactKind;
  libraryId?: number;
  mimeType?: string;
  name: string;
  nodeId?: number;
}

export type AgentPresentationAction =
  | { action: 'agent.operation.reconcile'; label: string; libraryId: number; sessionId: string; toolRunId: string; expectedRevision: number }
  | {
      action: 'artifact.preview';
      artifact: AgentArtifactReference;
      label: string;
    }
  | {
      action: 'tree.revealNode';
      label: string;
      libraryId: number;
      nodeId: number;
    }
  | {
      action: 'workspace.openNode';
      label: string;
      libraryId: number;
      nodeId: number;
    }
  | {
      action: 'agent.interaction.submit';
      interactionId: string;
      label: string;
      response: AgentInteractionResponse;
    };

export type AgentPresentationTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export type AgentPresentationBlock =
  | {
      detail?: string;
      label: string;
      tone: AgentPresentationTone;
      type: 'status';
    }
  | {
      label: string;
      percent?: number;
      type: 'progress';
    }
  | {
      approvalId: string;
      type: 'approval';
    }
  | {
      actions?: AgentPresentationAction[];
      artifact: AgentArtifactReference;
      type: 'artifact';
    }
  | {
      attachmentId: string;
      alt: string;
      type: 'attachment-image';
    }
  | {
      tree: string;
      truncated: boolean;
      scope?: { kind: 'window' } | { kind: 'menu' } | { kind: 'element-ancestor'; ancestorLevels: number };
      scopeScanComplete?: boolean;
      type: 'computer-ax';
    }
  | {
      entries: Array<{ label: string; value: string; outputStream?: 'stdout' | 'stderr' }>;
      actions?: AgentPresentationAction[];
      collapsible?: boolean;
      title?: string;
      type: 'details';
    }
  | {
      interactionId: string;
      multiple?: boolean;
      options: AgentInteractionOption[];
      prompt: string;
      response?: Extract<AgentInteractionResponse, { kind: 'choice' }>;
      status: AgentInteractionStatus;
      submitLabel?: string;
      title?: string;
      type: 'choice';
    }
  | {
      fields: AgentInteractionField[];
      interactionId: string;
      prompt: string;
      response?: Extract<AgentInteractionResponse, { kind: 'form' }>;
      status: AgentInteractionStatus;
      submitLabel?: string;
      title?: string;
      type: 'form';
    }
  | {
      message: string;
      title?: string;
      tone: AgentPresentationTone;
      type: 'notice';
    };
