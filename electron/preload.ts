import {
  ADDRESS_POPUP_PREPARE, ADDRESS_POPUP_PLACE, ADDRESS_POPUP_CLOSE, ADDRESS_POPUP_CLOSED, type BrowserAddressPopupBridge,
} from '../src/shared/browser-address-popup'
import type { HlsPreviewRead } from './service/embedded-browser/contracts/hls-preview'
// 渲染进程中的Bridge API
import { ipcRenderer, contextBridge as electronContextBridge, webUtils } from 'electron'
import { COLLECT_DROPPED_UPLOAD_FILES, type DesktopUploadFileEntry } from '../src/shared/desktop-upload'
import { DISPATCH_PICKER_ACTION, REPLY_PICKER_ACTION, REQUEST_PICKER_ACTION, type BrowserLibraryPickerProps,
  type PickerActionAttempt, type PickerActionRequest, type PickerActionResponse } from '../src/shared/browser-library-picker'
import type { BrowserWorkspaceHost, EmbeddedBrowserBounds } from '../src/shared/browser-workspace-host'
import { BROWSER_PAGE_TAB, type BrowserPageTabEvent } from '../src/shared/browser-page-tab'
import { RECEIVE_MEDIA_HUB_ACTION, SEND_MEDIA_HUB_ACTION, type MediaHubActionRequest } from '../src/shared/media-hub-overlay';
import { DIRECTORY_MENU_CANCEL_CHANNEL, DIRECTORY_MENU_OPEN_CHANNEL, type BrowserToolbarMenuBridge } from '../src/shared/directory-menu'
import {
  DISPATCH_UPLOAD_PROVIDER_CHECK,
  REPLY_UPLOAD_PROVIDER_CHECK,
  REQUEST_UPLOAD_PROVIDER_CHECK,
  type UploadProviderCheckAttempt,
  type UploadProviderCheckReply,
  type UploadProviderCheckRequest,
} from '../src/shared/upload-confirm-overlay'
import type { AgentSessionDirectorySummary, AgentSessionGroup, AgentSessionGroupInput, AgentSessionOrganizationInput, AgentSessionListFilter } from '../src/shared/agent/agent-session-management';
import type { EmbeddedBrowserCaptureRuleSet } from './service/embedded-browser/contracts/capture-settings'
import type { EmbeddedBrowserStatePayload } from './service/embedded-browser/contracts/tab-state'
import type { NativeDownloadSessionPayload } from './service/embedded-browser/processing/native-download-session'
import type {
  EmbeddedBrowserExternalToolDispatchRequest,
  EmbeddedBrowserExternalToolReceipt,
  EmbeddedBrowserExternalToolKey,
  EmbeddedBrowserExternalToolOption,
  EmbeddedBrowserExternalToolSettings,
} from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools'
import type { AppUpdateSnapshot } from '@/features/app-update/types'
import type {
  EmbeddedBrowserStagePageDragRequest,
  EmbeddedBrowserStagedPageDragFile,
} from '@/features/file-transfer/model/browser-drag-transfer'
import type { LibraryFileBrowserDropResult } from '@/features/file-transfer/model/file-transfer'
import type {
  EmbeddedBrowserDashTaskEventPayload,
  EmbeddedBrowserHlsTaskEventPayload,
} from './service/embeddedBrowserMainTypes'
import type {
  AIServiceCompletionInput,
  AIServiceRunSessionHandle,
  AIServiceSaveInput,
  AIServiceSnapshot,
} from '@/features/ai-services/ai-service.types'
import type {
  AgentChatRequest,
  AgentChatStartResult,
  AgentChatStreamEvent,
  AgentFileAuthorityCompletionV1,
  AgentFileAuthorityRequestV1,
  AgentInteractionSubmissionRequest,
  AgentInteractionSubmissionResult,
  AgentMediaArtifactReleaseRequest,
  AgentMediaArtifactSaveRequest,
  AgentMediaArtifactSaveResult,
  AgentMediaArtifactUploadRequest,
  AgentMediaArtifactUploadResult,
  AgentMediaAudioExtractionRequest,
  AgentMediaAudioExtractionResult,
  AgentMediaInspectionRequest,
  AgentMemoryCursor,
  AgentMemoryDeleteRequest,
  AgentMemoryItem,
  AgentMemoryPage,
  AgentMemoryUpdateRequest,
  AgentOwnerScope,
  AgentSessionCursor,
  AgentSessionPage,
  AgentSessionSnapshot,
  AgentSessionSummary,
  AgentToolApprovalDecisionRequest,
  AgentToolApprovalDecisionResult,
  AgentToolExecutionCompletion,
  AgentToolExecutionCommit,
  AgentToolAccessCheck,
  AgentToolExecutionProgressRequest,
  AgentToolPrepareCompletion,
} from '@/shared/agent/agent.types'
import type {
  AgentShellLogPageRequestV1,
  AgentShellLogPageV1,
  AgentShellPermissionMode,
  AgentShellSettingsSnapshot,
} from '@/shared/agent/shell/agent-shell.types'
import type { AgentFileChangeList, AgentFileChangeListRequest, AgentFileChangePrepareRequest,
  AgentFileDiffRequest, AgentFileDiffResult, AgentFileDiffCancelRequest } from '@/shared/agent/agent-file-changes';
import type {
  QQMusicLyricsOperation,
  QQMusicLyricsPreview,
  QQMusicLyricsSearchInput,
  QQMusicLyricsSong,
  QQMusicLyricsStatus,
} from '@/shared/qqmusic-lyrics/qqmusic-lyrics.types'

import {
  WORKSPACE_WINDOW_CLOSED, WORKSPACE_WINDOW_CONTROL, WORKSPACE_WINDOW_PREPARE, WORKSPACE_WINDOW_STACK, type WorkspaceWindowLayer, type WorkspaceWindowCloseReason,
} from '../src/shared/workspace-tab-window'

import { FILE_TRANSFER, type TransferEvent } from '../src/shared/workspace-file-transfer'
import { COLLECTOR_IPC, type CollectorDispatch } from '../src/shared/chrome-collector'
import { isSystemMemoryLow, privateMemoryBytes } from './system-memory'

// Electron 的 API 接受任意对象。按 Window 声明校验每个桥的注册名和实现。
type BridgeName = Extract<keyof Window, `electron${string}` | 'ipcRenderer'>
const contextBridge: {
  exposeInMainWorld<Name extends BridgeName>(name: Name, api: NonNullable<Window[Name]>): void
} = electronContextBridge

contextBridge.exposeInMainWorld('electronChromeCollector', {
  bind: owner => ipcRenderer.invoke(COLLECTOR_IPC.bind, owner),
  onRequest: listener => {
    const receive = (_event: Electron.IpcRendererEvent, request: CollectorDispatch) => listener(request)
    ipcRenderer.on(COLLECTOR_IPC.dispatch, receive)
    return () => { ipcRenderer.off(COLLECTOR_IPC.dispatch, receive) }
  },
  reply: (id, result) => ipcRenderer.invoke(COLLECTOR_IPC.reply, id, result),
  stageDroppedImage: (source, readId) => ipcRenderer.invoke(COLLECTOR_IPC.stage, source, readId),
  cancelRead: id => ipcRenderer.invoke(COLLECTOR_IPC.cancel, id),
})

contextBridge.exposeInMainWorld('electronWorkspaceFileTransfer', {
  rail: value => ipcRenderer.send(FILE_TRANSFER + ':rail', value),
  preview: value => ipcRenderer.invoke(FILE_TRANSFER + ':preview', value),
  drop: (value, payload) => ipcRenderer.invoke(FILE_TRANSFER + ':drop', value, payload),
  respond: (ticket, accepted) => ipcRenderer.send(FILE_TRANSFER + ':ack', ticket, accepted),
  complete: (ticket, released) => ipcRenderer.send(FILE_TRANSFER + ':complete', ticket, released),
  onEvent: listener => {
    const receive = (_event: Electron.IpcRendererEvent, value: TransferEvent) => listener(value)
    ipcRenderer.on(FILE_TRANSFER, receive)
    return () => { ipcRenderer.off(FILE_TRANSFER, receive) }
  },
})

contextBridge.exposeInMainWorld('electronWorkspaceTabWindows', {
  isSystemMemoryLow,
  async getRendererPrivateBytes() {
    try {
      return privateMemoryBytes((await process.getProcessMemoryInfo()).private)
    } catch {
      return null
    }
  },
  onStack: listener => {
    const callback = (_event: Electron.IpcRendererEvent, layers: WorkspaceWindowLayer[]) => listener(layers)
    ipcRenderer.on(WORKSPACE_WINDOW_STACK, callback)
    return () => { ipcRenderer.off(WORKSPACE_WINDOW_STACK, callback) }
  },
  prepare: (id, opening) => ipcRenderer.sendSync(WORKSPACE_WINDOW_PREPARE, id, opening),
  control: (id, action, point) => ipcRenderer.send(WORKSPACE_WINDOW_CONTROL, id, action, point),
  onClosed: listener => {
    const callback = (_event: Electron.IpcRendererEvent, id: string, reason: WorkspaceWindowCloseReason) => listener(id, reason)
    ipcRenderer.on(WORKSPACE_WINDOW_CLOSED, callback)
    return () => { ipcRenderer.off(WORKSPACE_WINDOW_CLOSED, callback) }
  },
})

// Only the isolated preload can associate a native selection with a later preview.
// Keep a bounded list for tab reloads in this document. Uploads do not grant edits.
const localEditorPaths = new Set<string>()
function rememberEditorPath(file: string) {
  if (!file) return
  localEditorPaths.delete(file)
  localEditorPaths.add(file)
  if (localEditorPaths.size > 2048) localEditorPaths.delete(localEditorPaths.values().next().value!)
}

contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    return ipcRenderer.on(channel, (event, ...args) => listener(event, ...args))
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    return ipcRenderer.off(channel, ...omit)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    if (typeof channel !== 'string' || channel === COLLECT_DROPPED_UPLOAD_FILES || channel === 'file:preview-local'
      || channel === 'file:save-local-text' || channel === 'file:copy-local-text') {
      throw new TypeError('Use the dedicated file bridge')
    }
    return ipcRenderer.invoke(channel, ...omit)
  },
})

contextBridge.exposeInMainWorld('electronAPI', {
  getStaticData: () => ipcRenderer.invoke('sys:get-static-data'),
  openTextFile: (options?: {
    filters?: Array<{
      name: string;
      extensions: string[];
    }>;
  }) => ipcRenderer.invoke('file:open', options),
  readLocalChromeBookmarks: () => ipcRenderer.invoke('file:read-local-chrome-bookmarks'),
  readTextFile: (filePath: string) => ipcRenderer.invoke('file:read-text', filePath),
  readLocalPreview: (filePath: string) => ipcRenderer.invoke('file:preview-local', filePath, localEditorPaths.has(filePath)),
  releaseLocalPreview: (url: string) => ipcRenderer.invoke('file:release-local', url),
  readVideoTrack: (request: import('../src/shared/video-tracks').VideoTrackRequest) => ipcRenderer.invoke('video-track:read', request),
  cancelVideoTrack: (id: string) => ipcRenderer.send('video-track:cancel', id),
  saveVideoSubtitle: (request: import('../src/shared/subtitle-tool').SubtitleToolRequest) => ipcRenderer.invoke('media-tool:save-video-subtitle', request),
  cancelVideoSubtitle: (taskId: string) => ipcRenderer.invoke('media-tool:cancel-video-subtitle', taskId),
  getLocalEditorPath: (file: File) => {
    const filePath = webUtils.getPathForFile(file)
    rememberEditorPath(filePath)
    return filePath
  },
  pickLocalFiles: async (windowId?: string) => {
    const paths: string[] = await ipcRenderer.invoke('file:pick-local', windowId)
    paths.forEach(rememberEditorPath)
    return paths
  },
  saveLocalText: (url, original, content) => ipcRenderer.invoke('file:save-local-text', url, original, content),
  saveLocalTextCopy: (url, content) => ipcRenderer.invoke('file:copy-local-text', url, content),
  setLocalFileWindows: (ids: string[]) => ipcRenderer.send('file:local-windows', ids),
  onOpenLocalFiles: (listener: (windowId: string) => void) => {
    const callback = (_event: Electron.IpcRendererEvent, id: string) => listener(id)
    ipcRenderer.on('file:request-open-local', callback)
    return () => { ipcRenderer.off('file:request-open-local', callback) }
  },
  pdfFileAction: (action: 'open' | 'save', source: string, fileName?: string): Promise<'ok' | 'cancel'> =>
    ipcRenderer.invoke('pdf:file-action', action, source, fileName),
  writeTextFile: (filePath: string, content: string) => ipcRenderer.invoke('fs:write-text-file', filePath, content),
  pickUploadFiles: () => ipcRenderer.invoke('dialog:pick-upload-files'),
  pickUploadFolders: () => ipcRenderer.invoke('dialog:pick-upload-folders'),
  getDroppedFilePath: (file: File) => webUtils.getPathForFile(file),
  collectDroppedUploadFiles: async (files: File[]): Promise<DesktopUploadFileEntry[]> => {
    if (!Array.isArray(files)) throw new TypeError('Expected dropped files')
    const sources = []
    for (const file of files) {
      const localPath = webUtils.getPathForFile(file)
      if (!localPath) throw new TypeError('Expected a file on disk')
      sources.push({ localPath, type: file.type, relativePath: file.webkitRelativePath || '' })
    }
    return ipcRenderer.invoke(COLLECT_DROPPED_UPLOAD_FILES, sources)
  },
  pickDownloadDirectory: () => ipcRenderer.invoke('dialog:pick-download-directory'),
  getDownloadDirectory: () => ipcRenderer.invoke('fs:get-download-directory'),
  saveDownloadFile: (
    defaultFileName: string,
    options?: {
      filters?: Array<{
        name: string;
        extensions: string[];
      }>;
    },
  ) => ipcRenderer.invoke('dialog:save-download-file', defaultFileName, options),
  pickAutoImportDirectory: () => ipcRenderer.invoke('dialog:pick-auto-import-directory'),
  ensureDirectory: (baseDirectory: string, relativePath: string) =>
    ipcRenderer.invoke('fs:ensure-directory', baseDirectory, relativePath),
  saveStagedDownloadFile: (stagedPath: string, targetFilePath: string) =>
    ipcRenderer.invoke('fs:save-staged-download-file', stagedPath, targetFilePath),
  setDownloadConcurrency: (limit: number) => ipcRenderer.invoke('fs:set-download-concurrency', limit),
  downloadUrlToPath: (
    url: string,
    baseDirectory: string,
    relativePath: string,
    headers?: Record<string, string>,
  ) => ipcRenderer.invoke('fs:download-url-to-path', url, baseDirectory, relativePath, headers),
  claimAutoImportFiles: (watchDirectory: string, maxFiles?: number) =>
    ipcRenderer.invoke('fs:claim-auto-import-files', watchDirectory, maxFiles),
  cleanupAutoImportStagedFile: (stagedPath: string) =>
    ipcRenderer.invoke('fs:cleanup-auto-import-staged-file', stagedPath),
  createStagedTextFile: (fileName: string, content: string) =>
    ipcRenderer.invoke('fs:create-staged-text-file', fileName, content),
  createStagedBinaryFile: (fileName: string, base64: string) =>
    ipcRenderer.invoke('fs:create-staged-binary-file', fileName, base64),
  createTempImportDirectory: () =>
    ipcRenderer.invoke('fs:create-temp-import-directory'),
  getTempImportFileInfo: (filePath: string) =>
    ipcRenderer.invoke('fs:get-temp-import-file-info', filePath),
  cleanupStagedTextFile: (stagedPath: string) =>
    ipcRenderer.invoke('fs:cleanup-staged-text-file', stagedPath),
  cleanupTempImportPath: (targetPath: string) =>
    ipcRenderer.invoke('fs:cleanup-temp-import-path', targetPath),
  fileTransferGetDownloadUrlEnvironment: () =>
    ipcRenderer.invoke('file-transfer:get-download-url-environment'),
  fileTransferRegisterInternalDropClaim: (input: {
    claimId: string;
    fileName: string;
  }) => ipcRenderer.send('file-transfer:register-internal-drop-claim', input),
  fileTransferResolveDownloadUrlClaim: (input: {
    claimId: string;
    fileName: string;
    mimeType?: string;
    sourceUrl: string;
  }) => ipcRenderer.invoke('file-transfer:resolve-download-url-claim', input),
  fileTransferRejectDownloadUrlClaim: (input: {
    claimId: string;
    error: string;
    fileName?: string;
  }) => ipcRenderer.invoke('file-transfer:reject-download-url-claim', input),
  getFfmpegStatus: () => ipcRenderer.invoke('media-tool:ffmpeg-status'),
  installFfmpeg: () => ipcRenderer.invoke('media-tool:install-ffmpeg'),
  openFfmpegDownloadPage: () => ipcRenderer.invoke('media-tool:ffmpeg-download-page'),
  revealStagedMediaOutput: (filePath: string) => ipcRenderer.invoke('media-tool:reveal-staged-output', filePath),
  reserveMediaStart: (intent: import('./service/embedded-browser/contracts/media-selection').WorkspaceMediaStart) => ipcRenderer.invoke('media-tool:reserve-start', intent),
  releaseMediaStart: (id: string) => ipcRenderer.invoke('media-tool:release-start', id),
  processMediaFile: (payload: {
    startId?: string;
    libraryId?: number;
    inputFileName?: string;
    inputUrl: string;
    operation: 'extract-audio' | 'compress-video';
    outputDirectoryPath?: string;
  }) => ipcRenderer.invoke('media-tool:process-file', payload),
  prepareImagePreview: (payload: {
    nodeId?: number;
    libraryId?: number;
    url: string;
    fileName?: string;
    ext?: string;
    mimeType?: string;
    fileSize?: number;
    sourceVersion?: string;
  }) => ipcRenderer.invoke('image-preview:prepare', payload),
  onViewerZoomShortcut: (listener: (payload: { action: 'zoom-in' | 'zoom-out' | 'reset'; workspaceWindowId?: string }) => void) => {
    const wrapped = (
      _event: Electron.IpcRendererEvent,
      payload: { action: 'zoom-in' | 'zoom-out' | 'reset'; workspaceWindowId?: string },
    ) => {
      listener(payload);
    };
    ipcRenderer.on('app:viewer-zoom-shortcut', wrapped);
    return () => ipcRenderer.removeListener('app:viewer-zoom-shortcut', wrapped);
  },
  fetch: (url: string, options?: any) => ipcRenderer.invoke('http:fetch', url, options),
  fetchBinary: async (url: string, options?: import('../src/shared/binary-fetch').BinaryFetchOptions) => {
    const response = await ipcRenderer.invoke('http:fetch-binary', url, options);
    // An expected cancellation is a normal IPC reply, never a partial file or a logged IPC error.
    if (response === null) throw new DOMException('Binary request aborted', 'AbortError');
    return response;
  },
  fetchBinaryAbort: (requestId: string) => ipcRenderer.invoke('http:fetch-binary:abort', requestId),
  uploadPresignedPut: (args: import('../src/shared/upload-parts').PresignedFilePart) =>
    ipcRenderer.invoke('http:upload:presigned-put', args),
  uploadAbort: (uploadId: string) => ipcRenderer.invoke('http:upload:abort', uploadId),
  uploadFormData: (
    url: string,
    filePath: string,
    formDataParams?: Record<string, string>,
    headers?: Record<string, string>,
    uploadId?: string,
  ) => ipcRenderer.invoke('http:upload:formdata', url, filePath, formDataParams, headers, uploadId),
  uploadFormDataAbort: (uploadId: string) => ipcRenderer.invoke('http:upload:formdata:abort', uploadId),
  onUploadProgress: (listener: (payload: {
    uploadId: string;
    partNumber: number;
    uploadedBytes: number;
    totalBytes: number;
    percentage: number;
    speedBps: number;
  }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: {
      uploadId: string;
      partNumber: number;
      uploadedBytes: number;
      totalBytes: number;
      percentage: number;
      speedBps: number;
    }) => {
      listener(payload);
    };
    ipcRenderer.on('http:upload:progress', wrapped);
    return () => ipcRenderer.removeListener('http:upload:progress', wrapped);
  },
})

contextBridge.exposeInMainWorld('electronAppUpdate', {
  getState: (): Promise<AppUpdateSnapshot> => ipcRenderer.invoke('app-update:get-state'),
  check: (): Promise<AppUpdateSnapshot> => ipcRenderer.invoke('app-update:check'),
  download: (): Promise<AppUpdateSnapshot> => ipcRenderer.invoke('app-update:download'),
  install: (): Promise<AppUpdateSnapshot> => ipcRenderer.invoke('app-update:install'),
  onStateChange: (listener: (snapshot: AppUpdateSnapshot) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, snapshot: AppUpdateSnapshot) => listener(snapshot);
    ipcRenderer.on('app-update:state', wrapped);
    return () => ipcRenderer.removeListener('app-update:state', wrapped);
  },
})

contextBridge.exposeInMainWorld('electronAIService', {
  list: (): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:list'),
  revealApiKey: (id: string): Promise<string> => ipcRenderer.invoke('ai-service:reveal-api-key', id),
  save: (input: AIServiceSaveInput): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:save', input),
  setActive: (id: string): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:set-active', id),
  reorder: (orderedIds: string[]): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:reorder', orderedIds),
  duplicate: (id: string): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:duplicate', id),
  delete: (id: string): Promise<AIServiceSnapshot> => ipcRenderer.invoke('ai-service:delete', id),
  listModels: (options?: { forceRefresh?: boolean }): Promise<string[]> => ipcRenderer.invoke('ai-service:list-models', options),
  getModelCapabilities: (model: string): Promise<import('../src/shared/ai-fast-mode').AIServiceModelCapabilities> => ipcRenderer.invoke('ai-service:model-capabilities', model),
  beginRun: (profileId: string): Promise<AIServiceRunSessionHandle> => (
    ipcRenderer.invoke('ai-service:run:begin', profileId)
  ),
  endRun: (runSessionId: string): Promise<boolean> => ipcRenderer.invoke('ai-service:run:end', runSessionId),
  complete: (input: AIServiceCompletionInput): Promise<string> => ipcRenderer.invoke('ai-service:complete', input),
})

contextBridge.exposeInMainWorld('electronAgentRendering', {
  register: (input: import('../src/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationInput): Promise<import('../src/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationToken> =>
    ipcRenderer.invoke('agent:workspace-rendering:register', input),
  unregister: (token: import('../src/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationToken): Promise<boolean> =>
    ipcRenderer.invoke('agent:workspace-rendering:unregister', token),
});

contextBridge.exposeInMainWorld('electronComputerControls', {
  register: (input: import('../src/shared/computer-use/first-party-control-contract').FirstPartyRegistrationInput): Promise<import('../src/shared/computer-use/first-party-control-contract').FirstPartyRegistrationToken> =>
    ipcRenderer.invoke('agent:computer-controls:register', input),
  unregister: (token: import('../src/shared/computer-use/first-party-control-contract').FirstPartyRegistrationToken): Promise<boolean> =>
    ipcRenderer.invoke('agent:computer-controls:unregister', token),
  complete: (response: import('../src/shared/computer-use/first-party-control-contract').FirstPartyControlResponse): Promise<boolean> =>
    ipcRenderer.invoke('agent:computer-controls:complete', response),
  onRequest: (listener: (request: import('../src/shared/computer-use/first-party-control-contract').FirstPartyControlRequest) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, request: import('../src/shared/computer-use/first-party-control-contract').FirstPartyControlRequest) => listener(request);
    ipcRenderer.on('agent:computer-controls:requested', wrapped);
    return () => ipcRenderer.removeListener('agent:computer-controls:requested', wrapped);
  },
});

contextBridge.exposeInMainWorld('electronAgent', {
  reconcilePluginOperation: (input: import('../src/shared/agent/agent.types').AgentPluginOperationReconcileRequest): Promise<import('../src/shared/agent/agent.types').AgentToolActivitySnapshot> =>
    ipcRenderer.invoke('agent:plugin-operation:reconcile', input),
  importAttachment: (input: import('../src/shared/agent/agent-attachments').AgentAttachmentImport) => ipcRenderer.invoke('agent:attachment:import', input),
  discardAttachment: (input: import('../src/shared/agent/agent-attachments').AgentAttachmentScope & { id: string }) => ipcRenderer.invoke('agent:attachment:discard', input),
  previewAttachment: (input: import('../src/shared/agent/agent-attachments').AgentAttachmentPreviewRequest) => ipcRenderer.invoke('agent:attachment:preview', input),
  startChat: (input: AgentChatRequest): Promise<AgentChatStartResult> => (
    ipcRenderer.invoke('agent:chat:start', input)
  ),
  stopChat: (sessionId: string): Promise<boolean> => ipcRenderer.invoke('agent:chat:stop', sessionId),
  releaseOwner: (): Promise<boolean> => ipcRenderer.invoke('agent:owner:release'),
  getShellSettings: (): Promise<AgentShellSettingsSnapshot> => (
    ipcRenderer.invoke('agent:shell:settings:get')
  ),
  updateShellPermissionMode: (
    permissionMode: AgentShellPermissionMode,
  ): Promise<AgentShellSettingsSnapshot> => (
    ipcRenderer.invoke('agent:shell:settings:update', permissionMode)
  ),
  readShellLogPage: (input: AgentShellLogPageRequestV1): Promise<AgentShellLogPageV1> => (
    ipcRenderer.invoke('agent:shell:log:read-page', input)
  ),
  prepareFileChange: (input: AgentFileChangePrepareRequest): Promise<boolean> => (
    ipcRenderer.invoke('agent:file-change:prepare', input)
  ),
  listFileChanges: (input: AgentFileChangeListRequest): Promise<AgentFileChangeList> => (
    ipcRenderer.invoke('agent:file-changes:list', input)
  ),
  readFileDiff: (input: AgentFileDiffRequest): Promise<AgentFileDiffResult> => (
    ipcRenderer.invoke('agent:file-change:diff', input)
  ),
  cancelFileDiff: (input: AgentFileDiffCancelRequest): Promise<boolean> => (
    ipcRenderer.invoke('agent:file-change:diff:cancel', input)
  ),
  completeFileAuthority: (input: AgentFileAuthorityCompletionV1): Promise<boolean> => (
    ipcRenderer.invoke('agent:file-authority:complete', input)
  ),
  resolveToolApproval: (
    input: AgentToolApprovalDecisionRequest,
  ): Promise<AgentToolApprovalDecisionResult> => (
    ipcRenderer.invoke('agent:tool:approval:resolve', input)
  ),
  submitInteraction: (
    input: AgentInteractionSubmissionRequest,
  ): Promise<AgentInteractionSubmissionResult> => (
    ipcRenderer.invoke('agent:interaction:submit', input)
  ),
  completeToolPreparation: (input: AgentToolPrepareCompletion): Promise<boolean> => (
    ipcRenderer.invoke('agent:tool:prepare:complete', input)
  ),
  completeToolExecution: (input: AgentToolExecutionCompletion): Promise<boolean> => (
    ipcRenderer.invoke('agent:tool:execution:complete', input)
  ),
  markToolExecutionCommitted: (input: AgentToolExecutionCommit): Promise<boolean> => (
    ipcRenderer.invoke('agent:tool:execution:commit', input)
  ),
  reportToolExecutionProgress: (input: AgentToolExecutionProgressRequest): Promise<boolean> => (
    ipcRenderer.invoke('agent:tool:execution:progress', input)
  ),
  inspectMedia: (input: AgentMediaInspectionRequest) => (
    ipcRenderer.invoke('agent:media:inspect', input)
  ),
  extractMediaAudio: (
    input: AgentMediaAudioExtractionRequest,
  ): Promise<AgentMediaAudioExtractionResult> => (
    ipcRenderer.invoke('agent:media:extract-audio', input)
  ),
  releaseMediaArtifact: (input: AgentMediaArtifactReleaseRequest): Promise<boolean> => (
    ipcRenderer.invoke('agent:media:artifact:release', input)
  ),
  saveMediaArtifact: (
    input: AgentMediaArtifactSaveRequest,
  ): Promise<AgentMediaArtifactSaveResult> => (
    ipcRenderer.invoke('agent:media:artifact:save', input)
  ),
  uploadMediaArtifact: (
    input: AgentMediaArtifactUploadRequest,
  ): Promise<AgentMediaArtifactUploadResult> => (
    ipcRenderer.invoke('agent:media:artifact:upload', input)
  ),
  listSessions: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    query?: string,
    cursor?: AgentSessionCursor,
    filter?: AgentSessionListFilter,
  ): Promise<AgentSessionPage> => (
    ipcRenderer.invoke('agent:session:list', { cursor, libraryId, ownerScope, query, filter })
  ),
  getSession: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    sessionId: string,
    includeArchived?: boolean,
  ): Promise<AgentSessionSnapshot> => (
    ipcRenderer.invoke('agent:session:get', { libraryId, ownerScope, sessionId, includeArchived })
  ),
  renameSession: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    sessionId: string,
    title: string,
  ): Promise<AgentSessionSummary> => (
    ipcRenderer.invoke('agent:session:rename', { libraryId, ownerScope, sessionId, title })
  ),
  listGroups: (ownerScope: AgentOwnerScope, libraryId: number): Promise<AgentSessionDirectorySummary> =>
    ipcRenderer.invoke('agent:group:list', { ownerScope, libraryId }),
  verifyToolAccess: (input: AgentToolAccessCheck): Promise<boolean> =>
    ipcRenderer.invoke('agent:tool:access-check', input),
  saveGroup: (ownerScope: AgentOwnerScope, libraryId: number, group: AgentSessionGroupInput): Promise<AgentSessionGroup> =>
    ipcRenderer.invoke('agent:group:save', { ownerScope, libraryId, group }),
  deleteGroup: (ownerScope: AgentOwnerScope, libraryId: number, groupId: string, revision: number): Promise<boolean> =>
    ipcRenderer.invoke('agent:group:delete', { ownerScope, libraryId, groupId, revision }),
  organizeSession: (ownerScope: AgentOwnerScope, libraryId: number, sessionId: string, organization: AgentSessionOrganizationInput): Promise<AgentSessionSummary> =>
    ipcRenderer.invoke('agent:session:organize', { ownerScope, libraryId, sessionId, organization }),
  archiveSession: (ownerScope: AgentOwnerScope, libraryId: number, sessionId: string, archived: boolean, revision: number): Promise<AgentSessionSummary> =>
    ipcRenderer.invoke('agent:session:archive', { ownerScope, libraryId, sessionId, archived, revision }),
  deleteSession: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    sessionId: string,
  ): Promise<boolean> => (
    ipcRenderer.invoke('agent:session:delete', { libraryId, ownerScope, sessionId })
  ),
  listMemories: (
    ownerScope: AgentOwnerScope,
    libraryId: number,
    query?: string,
    cursor?: AgentMemoryCursor,
  ): Promise<AgentMemoryPage> => (
    ipcRenderer.invoke('agent:memory:list', { cursor, libraryId, ownerScope, query })
  ),
  updateMemory: (input: AgentMemoryUpdateRequest): Promise<AgentMemoryItem> => (
    ipcRenderer.invoke('agent:memory:update', input)
  ),
  deleteMemory: (input: AgentMemoryDeleteRequest): Promise<boolean> => (
    ipcRenderer.invoke('agent:memory:delete', input)
  ),
  onEvent: (listener: (event: AgentChatStreamEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: AgentChatStreamEvent) => {
      listener(payload)
    }
    ipcRenderer.on('agent:chat:event', wrapped)
    return () => ipcRenderer.removeListener('agent:chat:event', wrapped)
  },
  onFileAuthorityRequest: (listener: (request: AgentFileAuthorityRequestV1) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: AgentFileAuthorityRequestV1) => {
      listener(payload)
    }
    ipcRenderer.on('agent:file-authority:requested', wrapped)
    return () => ipcRenderer.removeListener('agent:file-authority:requested', wrapped)
  },
})

contextBridge.exposeInMainWorld('electronQQMusicLyrics', {
  status: (): Promise<QQMusicLyricsStatus> => ipcRenderer.invoke('qqmusic-lyrics:status'),
  requestCacheAccess: (): Promise<QQMusicLyricsOperation<QQMusicLyricsStatus | null>> => (
    ipcRenderer.invoke('qqmusic-lyrics:request-cache-access')
  ),
  search: (
    input: QQMusicLyricsSearchInput,
  ): Promise<QQMusicLyricsOperation<QQMusicLyricsSong[]>> => (
    ipcRenderer.invoke('qqmusic-lyrics:search', input)
  ),
  preview: (songId: number): Promise<QQMusicLyricsOperation<QQMusicLyricsPreview>> => (
    ipcRenderer.invoke('qqmusic-lyrics:preview', songId)
  ),
})

// 窗口控制 API
contextBridge.exposeInMainWorld('electronWindow', {
  setEditorsActive: (active: boolean, localEdits = false) => ipcRenderer.send('workspace:editors-active', active, localEdits),
  onFlushDrafts: (flush: () => Promise<boolean>) => {
    const handle = (_event: Electron.IpcRendererEvent, ticket: string) => {
      void Promise.resolve().then(flush).then(saved => ipcRenderer.send('workspace:drafts-settled', ticket, saved),
        () => ipcRenderer.send('workspace:drafts-settled', ticket, false));
    };
    ipcRenderer.on('workspace:flush-drafts', handle);
    return () => ipcRenderer.off('workspace:flush-drafts', handle);
  },
  setUploadActive: (active: boolean) => ipcRenderer.send('workspace:upload-active', active),
  newWorkspace: (libraryId?: number) => ipcRenderer.invoke('workspace:new-window', libraryId),
  onClosePrimaryTabs: (listener: () => void) => {
    const notify = () => listener();
    ipcRenderer.on('workspace:close-primary-tabs', notify);
    return () => ipcRenderer.off('workspace:close-primary-tabs', notify);
  },
  platform: process.platform === 'darwin' || process.platform === 'win32' || process.platform === 'linux'
    ? process.platform
    : 'unknown',
  minimize: () => ipcRenderer.send('window-minimize'),
  maximize: () => ipcRenderer.send('window-maximize'),
  close: () => ipcRenderer.send('window-close'),
  activate: (temporaryOnTop = false) => ipcRenderer.invoke('window-activate', temporaryOnTop),
  setThemeSource: (source: 'light' | 'dark' | 'system') => ipcRenderer.send('window-set-theme-source', source),
  getFullScreen: (): Promise<boolean> => ipcRenderer.invoke('window-get-full-screen'),
  onFullScreenChange: (listener: (fullScreen: boolean) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, fullScreen: boolean) => listener(fullScreen === true);
    ipcRenderer.on('window-full-screen-changed', wrapped);
    return () => ipcRenderer.removeListener('window-full-screen-changed', wrapped);
  },
});

if (process.platform === 'darwin') {
  contextBridge.exposeInMainWorld('electronDirectoryMenu', {
    open: request => ipcRenderer.invoke(DIRECTORY_MENU_OPEN_CHANNEL, request),
    cancel: requestId => ipcRenderer.invoke(DIRECTORY_MENU_CANCEL_CHANNEL, requestId),
  });
}

contextBridge.exposeInMainWorld('electronLibraryAccess', {
  bindCliOwner: owner => ipcRenderer.invoke('library-access:bind-cli-owner', owner),
  cliStatus: request => ipcRenderer.invoke('library-access:cli-status', request),
  revokeCli: request => ipcRenderer.invoke('library-access:cli-revoke', request),
  onCliChanged: listener => {
    const receive = (_event: Electron.IpcRendererEvent, id: number) => listener(id);
    ipcRenderer.on('library-access:cli-changed', receive);
    return () => ipcRenderer.removeListener('library-access:cli-changed', receive);
  },
  status: request => ipcRenderer.invoke('library-access:status', request),
  verify: (request, action) => ipcRenderer.invoke('library-access:verify', request, action),
  lock: request => ipcRenderer.invoke('library-access:lock', request),
  clear: () => ipcRenderer.invoke('library-access:clear'),
  onRelock: listener => {
    const receive = (_event: Electron.IpcRendererEvent, ids: number[]) => listener(ids);
    ipcRenderer.on('library-access:relock', receive);
    return () => ipcRenderer.removeListener('library-access:relock', receive);
  },
});

contextBridge.exposeInMainWorld('electronOverlay', {
  onMediaHubAction: (listener: (request: MediaHubActionRequest) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, request: MediaHubActionRequest) => listener(request);
    ipcRenderer.on(RECEIVE_MEDIA_HUB_ACTION, wrapped);
    return () => ipcRenderer.removeListener(RECEIVE_MEDIA_HUB_ACTION, wrapped);
  },
  open: (type: string, props: unknown, requestId?: string) =>
    ipcRenderer.invoke('overlay:open', { requestId, type, props }),
  update: (requestId: string, props: unknown) =>
    ipcRenderer.invoke('overlay:update', { requestId, props }),
  cancel: (requestId: string) =>
    ipcRenderer.invoke('overlay:cancel', { requestId }),
  openWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-downloads:open', host, id, props),
  updateWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-downloads:update', host, id, props),
  cancelWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string) =>
    ipcRenderer.invoke('workspace-downloads:cancel', host, id),
  openWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-site-info:open', host, id, props),
  updateWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-site-info:update', host, id, props),
  cancelWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string) =>
    ipcRenderer.invoke('workspace-site-info:cancel', host, id),
  openWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-bookmark-saved:open', host, id, props),
  updateWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string, props: unknown) =>
    ipcRenderer.invoke('workspace-bookmark-saved:update', host, id, props),
  cancelWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string) =>
    ipcRenderer.invoke('workspace-bookmark-saved:cancel', host, id),
  openWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string, props: BrowserLibraryPickerProps) =>
    ipcRenderer.invoke('workspace-library-picker:open', host, id, props),
  updateWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string, props: BrowserLibraryPickerProps) =>
    ipcRenderer.invoke('workspace-library-picker:update', host, id, props),
  cancelWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string) =>
    ipcRenderer.invoke('workspace-library-picker:cancel', host, id),
  onLibraryPickerAction: (listener: (attempt: PickerActionAttempt) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, attempt: PickerActionAttempt) => listener(attempt);
    ipcRenderer.on(DISPATCH_PICKER_ACTION, wrapped);
    return () => ipcRenderer.removeListener(DISPATCH_PICKER_ACTION, wrapped);
  },
  replyLibraryPickerAction: (host: BrowserWorkspaceHost | undefined, reply: PickerActionResponse) => host
    ? ipcRenderer.invoke('workspace-library-picker:reply', host, reply)
    : ipcRenderer.invoke(REPLY_PICKER_ACTION, reply),
  onUploadProviderCheck: (listener: (attempt: UploadProviderCheckAttempt) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, attempt: UploadProviderCheckAttempt) => listener(attempt);
    ipcRenderer.on(DISPATCH_UPLOAD_PROVIDER_CHECK, wrapped);
    return () => ipcRenderer.removeListener(DISPATCH_UPLOAD_PROVIDER_CHECK, wrapped);
  },
  replyUploadProviderCheck: (reply: UploadProviderCheckReply) =>
    ipcRenderer.invoke(REPLY_UPLOAD_PROVIDER_CHECK, reply),
});

contextBridge.exposeInMainWorld('electronOverlayHost', {
  sendMediaHubAction: (request: MediaHubActionRequest) => ipcRenderer.invoke(SEND_MEDIA_HUB_ACTION, request),
  onShow: (listener: (spec: { requestId: string; type: string; props: unknown }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, spec: { requestId: string; type: string; props: unknown }) => {
      listener(spec);
    };
    ipcRenderer.on('overlay:host:show', wrapped);
    return () => ipcRenderer.removeListener('overlay:host:show', wrapped);
  },
  onDismissFromMain: (listener: (payload: { requestId: string }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: { requestId: string }) => {
      listener(payload);
    };
    ipcRenderer.on('overlay:host:dismiss-from-main', wrapped);
    return () => ipcRenderer.removeListener('overlay:host:dismiss-from-main', wrapped);
  },
  onUpdate: (listener: (payload: { requestId: string; props: unknown }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: { requestId: string; props: unknown }) => {
      listener(payload);
    };
    ipcRenderer.on('overlay:host:update', wrapped);
    return () => ipcRenderer.removeListener('overlay:host:update', wrapped);
  },
  resolve: (requestId: string, result: unknown) =>
    ipcRenderer.send('overlay:host:resolve', { requestId, result }),
  dismiss: (requestId: string, reason?: string) =>
    ipcRenderer.send('overlay:host:dismiss', { requestId, reason }),
  requestLibraryPickerAction: (request: PickerActionRequest) => ipcRenderer.invoke(REQUEST_PICKER_ACTION, request),
  checkUploadProvider: (request: UploadProviderCheckRequest) =>
    ipcRenderer.invoke(REQUEST_UPLOAD_PROVIDER_CHECK, request),
  reportReady: () => ipcRenderer.send('overlay:host:ready'),
});

contextBridge.exposeInMainWorld('electronSystemVideo', {
  open: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowOpenPayload) => ipcRenderer.invoke('system-video-window:open', payload),
  close: () => ipcRenderer.invoke('system-video-window:close'),
  play: () => ipcRenderer.invoke('system-video-window:command', { type: 'play' }),
  pause: () => ipcRenderer.invoke('system-video-window:command', { type: 'pause' }),
  seek: (time: number) => ipcRenderer.invoke('system-video-window:command', { type: 'seek', time }),
  setPresentation: (presentation: import('./service/systemVideoWindowTypes').SystemVideoPresentation) =>
    ipcRenderer.invoke('system-video-window:command', { type: 'presentation', presentation }),
  onTrack: (listener: (direction: 'previous' | 'next') => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, direction: 'previous' | 'next') => listener(direction);
    ipcRenderer.on('system-video-window:track', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:track', wrapped);
  },
  onState: (listener: (payload: {
    currentTime: number;
    duration: number;
    isPlaying: boolean;
    volume: number;
    muted: boolean;
    ended: boolean;
  }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: {
      currentTime: number;
      duration: number;
      isPlaying: boolean;
      volume: number;
      muted: boolean;
      ended: boolean;
    }) => listener(payload);
    ipcRenderer.on('system-video-window:state', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:state', wrapped);
  },
  onClosed: (listener: (payload: {
    currentTime: number;
    duration: number;
    isPlaying: boolean;
    volume: number;
    muted: boolean;
    ended: boolean;
  } | null) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: {
      currentTime: number;
      duration: number;
      isPlaying: boolean;
      volume: number;
      muted: boolean;
      ended: boolean;
    } | null) => listener(payload);
    ipcRenderer.on('system-video-window:closed', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:closed', wrapped);
  },
});

contextBridge.exposeInMainWorld('electronSystemVideoHost', {
  onInit: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowInitPayload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: import('./service/systemVideoWindowTypes').SystemVideoWindowInitPayload) => listener(payload);
    ipcRenderer.on('system-video-window:host:init', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:host:init', wrapped);
  },
  onCopy: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCopy) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCopy) => listener(payload);
    ipcRenderer.on('system-video-window:host:copy', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:host:copy', wrapped);
  },
  onCommand: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCommandPayload) => void) => {
    const wrapped = (
      _event: Electron.IpcRendererEvent,
      payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCommandPayload,
    ) => listener(payload);
    ipcRenderer.on('system-video-window:host:command', wrapped);
    return () => ipcRenderer.removeListener('system-video-window:host:command', wrapped);
  },
  changeTrack: (direction: 'previous' | 'next') => ipcRenderer.send('system-video-window:host:track', direction),
  reportReady: () => ipcRenderer.send('system-video-window:host:ready'),
  reportState: (payload: {
    currentTime: number;
    duration: number;
    isPlaying: boolean;
    volume: number;
    muted: boolean;
    ended: boolean;
  }) => ipcRenderer.send('system-video-window:host:state', payload),
  close: () => ipcRenderer.send('system-video-window:host:close'),
});

const history: import('../src/shared/browser-history').BrowserHistoryBridge = {
  suggest: query => ipcRenderer.invoke('embedded-browser:history:suggest', query),
  removeSuggestion: token => ipcRenderer.invoke('embedded-browser:history:remove-suggestion', token),
  list: input => ipcRenderer.invoke('embedded-browser:history:list', input),
  remove: id => ipcRenderer.invoke('embedded-browser:history:remove', id),
  previewClear: range => ipcRenderer.invoke('embedded-browser:history:preview-clear', range),
  clear: token => ipcRenderer.invoke('embedded-browser:history:clear', token),
  onChanged: listener => {
    const wrapped = (_event: Electron.IpcRendererEvent, reason: import('../src/shared/browser-history').BrowserHistoryChange) => listener(reason);
    ipcRenderer.on('embedded-browser:history:changed', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:history:changed', wrapped);
  },
  onOpen: listener => {
    const wrapped = (_event: Electron.IpcRendererEvent, tabId: string) => listener(tabId);
    ipcRenderer.on('embedded-browser:history:open', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:history:open', wrapped);
  },
};
const addressPopup: BrowserAddressPopupBridge = {
  prepare: tabId => ipcRenderer.sendSync(ADDRESS_POPUP_PREPARE, tabId),
  place: (ticket, rect) => ipcRenderer.send(ADDRESS_POPUP_PLACE, ticket, rect),
  close: ticket => ipcRenderer.send(ADDRESS_POPUP_CLOSE, ticket),
  onClosed: listener => {
    const wrapped = (_event: Electron.IpcRendererEvent, ticket: string) => listener(ticket);
    ipcRenderer.on(ADDRESS_POPUP_CLOSED, wrapped);
    return () => ipcRenderer.removeListener(ADDRESS_POPUP_CLOSED, wrapped);
  },
};
const siteSecurity: import('../src/shared/browser-site-security').BrowserSiteSecurityBridge = {
  read: tabId => ipcRenderer.invoke('embedded-browser:site-security:read', tabId),
  readCookieCount: tabId => ipcRenderer.invoke('embedded-browser:site-security:cookie-count', tabId),
  onChanged: listener => {
    const wrapped = (_event: Electron.IpcRendererEvent, tabId: string) => listener(tabId);
    ipcRenderer.on('embedded-browser:site-security:changed', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:site-security:changed', wrapped);
  },
};
const toolbarMenu: BrowserToolbarMenuBridge = {
  open: ({ requestId, x, y, workspaceWindowId }) =>
    ipcRenderer.invoke(DIRECTORY_MENU_OPEN_CHANNEL, { kind: 'browser-more', requestId, x, y, workspaceWindowId }),
  cancel: requestId => ipcRenderer.invoke(DIRECTORY_MENU_CANCEL_CHANNEL, requestId),
};
const browserMedia: import('../src/shared/browser-media').BrowserMediaBridge = {
  list: () => ipcRenderer.invoke('browser-media:list'),
  command: (target, command) => ipcRenderer.invoke('browser-media:command', target, command),
  onChange: listener => {
    const wrapped = (_event: Electron.IpcRendererEvent, tabs: import('../src/shared/browser-media').BrowserMediaTab[]) => listener(tabs);
    ipcRenderer.on('browser-media:changed', wrapped);
    return () => ipcRenderer.removeListener('browser-media:changed', wrapped);
  },
};
contextBridge.exposeInMainWorld('electronBrowserMedia', browserMedia);
contextBridge.exposeInMainWorld('electronEmbeddedBrowser', {
  toolbarMenu,
  siteSecurity,
  addressPopup,
  history,
  onPageTab: (listener: (event: BrowserPageTabEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: BrowserPageTabEvent) => listener(payload);
    ipcRenderer.on(BROWSER_PAGE_TAB, wrapped);
    return () => ipcRenderer.removeListener(BROWSER_PAGE_TAB, wrapped);
  },
  onOpenWebUrl: (listener: (payload: { url: string }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: { url: string }) => listener(payload);
    ipcRenderer.on('app:open-web-url', wrapped);
    return () => ipcRenderer.removeListener('app:open-web-url', wrapped);
  },
  setMemorySaver: (settings: import('../src/shared/tab-memory-saver').BrowserMemorySaverSettings, visibleTabs: string[]) =>
    ipcRenderer.invoke('embedded-browser:memory-saver:set', settings, visibleTabs),
  getRecommendedTransferBufferMiB: () => ipcRenderer.invoke('embedded-browser:transfer-buffer:recommended'),
  setTransferBufferMiB: (limitMiB: number | null) => ipcRenderer.invoke('embedded-browser:transfer-buffer:set', limitMiB),
  getPagePrivateBytes: (tabId: string) =>
    ipcRenderer.invoke('embedded-browser:page-private-bytes', tabId).catch(() => null),
  activateTab: (tabId: string | null, host?: BrowserWorkspaceHost) => ipcRenderer.invoke('embedded-browser:activate-tab', tabId, host),
  acknowledgeDownloadHandoff: (downloadId: string) => ipcRenderer.invoke('embedded-browser:download-handoff:acknowledge', downloadId),
  stageCaptureStream: (id: string) => ipcRenderer.invoke('embedded-browser:download:stage-stream', id),
  sendCaptureStreamPart: (ticket: import('./service/embedded-browser/contracts/capture-upload').CaptureStreamTicket) => ipcRenderer.invoke('embedded-browser:download:stream-part', ticket),
  keepCaptureUploadQueued: (id: string) => ipcRenderer.invoke('embedded-browser:download:upload-queued', id),
  sendCaptureUploadParts: (batch: import('./service/embedded-browser/contracts/capture-upload').CaptureUploadBatch) => ipcRenderer.invoke('embedded-browser:download:upload-parts', batch),
  cancelDownload: (downloadId: string) => ipcRenderer.invoke('embedded-browser:download:cancel', downloadId),
  cleanupDownloadFile: (tempPath: string) => ipcRenderer.invoke('embedded-browser:cleanup-download-file', tempPath),
  reserveTaskStart: (tabId: string, requestId: string) => ipcRenderer.invoke('embedded-browser:task:reserve-start', tabId, requestId),
  releaseTaskStart: (tabId: string, requestId: string) => ipcRenderer.invoke('embedded-browser:task:release-start', tabId, requestId),
  closeLibrary: (libraryId: number) => ipcRenderer.invoke('embedded-browser:close-library', libraryId),
  closeAll: () => ipcRenderer.invoke('embedded-browser:close-all'),
  closeTab: (tabId: string) => ipcRenderer.invoke('embedded-browser:close-tab', tabId),
  deactivate: (host?: BrowserWorkspaceHost) => ipcRenderer.invoke('embedded-browser:deactivate', host),
  goBack: (tabId: string) => ipcRenderer.invoke('embedded-browser:go-back', tabId),
  goForward: (tabId: string) => ipcRenderer.invoke('embedded-browser:go-forward', tabId),
  navigate: (tabId: string, url: string, host?: BrowserWorkspaceHost) => ipcRenderer.invoke('embedded-browser:navigate', tabId, url, host),
  openMappedFile: (
    tabId: string,
    pageUrl: string,
    sourceUrl: string,
    fileName: string,
    host?: BrowserWorkspaceHost,
  ) => ipcRenderer.invoke('embedded-browser:open-mapped-file', tabId, pageUrl, sourceUrl, fileName, host),
  stagePageDrag: (input: EmbeddedBrowserStagePageDragRequest) => (
    ipcRenderer.invoke('embedded-browser:page-drag:stage', input) as Promise<EmbeddedBrowserStagedPageDragFile[]>
  ),
  resolveFavicon: (payload: { iconUrl?: string; pageUrl?: string }) =>
    ipcRenderer.invoke('embedded-browser:resolve-favicon', payload),
  onStateChange: (listener: (payload: EmbeddedBrowserStatePayload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EmbeddedBrowserStatePayload) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:state', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:state', wrapped);
  },
  onLibraryFileDropResult: (listener: (payload: LibraryFileBrowserDropResult) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: LibraryFileBrowserDropResult) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:library-file-drop-result', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:library-file-drop-result', wrapped);
  },
  onDownload: (listener: (payload: NativeDownloadSessionPayload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: NativeDownloadSessionPayload) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:download', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:download', wrapped);
  },
  onHlsRetryReleased: (listener: (payload: { tabId: string; requestId: string }) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: { tabId: string; requestId: string }) => listener(payload);
    ipcRenderer.on('embedded-browser:hls-retry-released', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:hls-retry-released', wrapped);
  },
  onHlsTask: (listener: (payload: EmbeddedBrowserHlsTaskEventPayload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EmbeddedBrowserHlsTaskEventPayload) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:hls-task', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:hls-task', wrapped);
  },
  onDashTask: (listener: (payload: EmbeddedBrowserDashTaskEventPayload) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EmbeddedBrowserDashTaskEventPayload) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:dash-task', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:dash-task', wrapped);
  },
  onResourceStateChange: (listener: (payload: import('./service/embedded-browser/contracts/captured-resource').ResourceStateChange) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: import('./service/embedded-browser/contracts/captured-resource').ResourceStateChange) => {
      listener(payload);
    };
    ipcRenderer.on('embedded-browser:resource-state-change', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:resource-state-change', wrapped);
  },
  openTab: (tabId: string, url?: string, host?: BrowserWorkspaceHost) => ipcRenderer.invoke('embedded-browser:open-tab', tabId, url, host),
  exportCapturedResource: (tabId: string, resourceId: string) =>
    ipcRenderer.invoke('embedded-browser:resource:export', tabId, resourceId),
  listCapturedResources: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:list', tabId) as Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>,
  listDownloadHandoff: () => ipcRenderer.invoke('embedded-browser:download-handoff:list'),
  listActiveDownloads: () => ipcRenderer.invoke('embedded-browser:download:list-active'),
  listHlsTaskSnapshots: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:list-hls-task-snapshots', tabId) as Promise<EmbeddedBrowserHlsTaskEventPayload[]>,
  listDashTaskSnapshots: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:list-dash-task-snapshots', tabId) as Promise<EmbeddedBrowserDashTaskEventPayload[]>,
  openCapturedResource: (tabId: string, resourceId: string) =>
    ipcRenderer.invoke('embedded-browser:resource:open', tabId, resourceId),
  readCapturedResource: (tabId: string, resourceId: string) =>
    ipcRenderer.invoke('embedded-browser:resource:read', tabId, resourceId),
  processMediaSelection: (request: import('./service/embedded-browser/contracts/media-selection').WorkspaceMediaSelectionRequest) =>
    ipcRenderer.invoke('embedded-browser:workspace:process-media', request),
  inspectCaptureTempFiles: () => ipcRenderer.invoke('embedded-browser:capture-temp:inspect'),
  clearCaptureTempFiles: () => ipcRenderer.invoke('embedded-browser:capture-temp:clear'),
  openLegacyCaptureTempFolder: () => ipcRenderer.invoke('embedded-browser:capture-temp:open-legacy-import'),
  openLegacyCaptureWorkFolder: () => ipcRenderer.invoke('embedded-browser:capture-temp:open-legacy-work'),
  releaseBufferedImportForCleanup: (directory: string) => ipcRenderer.invoke('embedded-browser:capture-temp:release', directory),
  stageBufferedLibraryExport: (tabId: string, selection: import('./service/embedded-browser/contracts/captured-resource').BufferedLibrarySelection) =>
    ipcRenderer.invoke('embedded-browser:resource:stage-buffered-import', tabId, selection),
  finishBufferedLibraryExport: (tabId: string, receiptId: string, imported: boolean) =>
    ipcRenderer.invoke('embedded-browser:resource:finish-buffered-import', tabId, receiptId, imported),
  saveCapturedResource: (tabId: string, payload: {
    resourceId?: string;
    suggestedFileName?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:save', tabId, payload),
  getCatchToolkitState: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:catch-toolkit:get-state', tabId),
  updateCatchToolkitState: (tabId: string, payload: Partial<import('./service/embedded-browser/cat-catch-port/deep-search/toolkit-state').CatchToolkitPreferences>) => ipcRenderer.invoke('embedded-browser:resource:catch-toolkit:update-state', tabId, payload),
  clearCatchMediaCache: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:catch-toolkit:clear-cache', tabId),
  clearCacheAndReload: (tabId: string) => ipcRenderer.invoke('embedded-browser:clear-cache-reload', tabId),
  resetPageStorageAndReload: (tabId: string) => ipcRenderer.invoke('embedded-browser:reset-page-storage', tabId),
  pickCatchMediaPlayer: (tabId: string, picking = true) => ipcRenderer.invoke('embedded-browser:resource:catch-toolkit:pick-player', tabId, picking),
  restartCatchMediaCapture: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:catch-toolkit:restart', tabId),
  mergeCapturedMseResources: (tabId: string, payload: import('./service/embeddedBrowserMainTypes').EmbeddedBrowserCapturedResourceMergePayload) =>
    ipcRenderer.invoke('embedded-browser:resource:merge-mse', tabId, payload),
  transcodeCapturedResource: (tabId: string, payload: {
    startId?: string;
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    outputFormat?: string;
    resourceId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:transcode', tabId, payload),
  openHlsPreview: (tabId: string, resourceId: string) => ipcRenderer.invoke('embedded-browser:hls-preview:open', tabId, resourceId),
  readHlsPreview: (tabId: string, request: HlsPreviewRead) => ipcRenderer.invoke('embedded-browser:hls-preview:read', tabId, request),
  closeHlsPreview: (tabId: string, sessionId: string, requestId?: string) => ipcRenderer.invoke('embedded-browser:hls-preview:close', tabId, sessionId, requestId),
  inspectHlsSelection: (tabId: string, payload: { resourceId: string; variantUrl?: string; audioRenditionUrl?: string }) =>
    ipcRenderer.invoke('embedded-browser:resource:inspect-hls-selection', tabId, payload),
  downloadHlsManifest: (tabId: string, payload: {
    variantUrl?: string;
    audioRenditionUrl?: string;
    manualKeyBase64?: string;
    segmentQuery?: string;
    durationSeconds?: number;
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    resourceId: string;
    requestId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-hls', tabId, payload),
  startHlsRecording: (tabId, payload) => ipcRenderer.invoke('embedded-browser:resource:start-hls-recording', tabId, payload),
  stopHlsRecording: (tabId: string, payload: {
    requestId?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:stop-hls-recording', tabId, payload),
  discardHlsRecording: (tabId: string, payload: {
    requestId?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:discard-hls-recording', tabId, payload),
  startDashRecording: (tabId: string, payload: {
    ffmpegPath?: string;
    manifestUrl: string;
    outputDirectoryPath?: string;
    resourceId: string;
    requestId: string;
    selectedAudioRepresentationId?: string;
    selectedVideoRepresentationId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:start-dash-recording', tabId, payload),
  stopDashRecording: (tabId: string, payload: {
    requestId?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:stop-dash-recording', tabId, payload),
  discardDashRecording: (tabId: string, payload: {
    requestId?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:discard-dash-recording', tabId, payload),
  downloadHlsTracks: (tabId: string, payload: {
    audioResourceId: string;
    durationSeconds?: number;
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    requestId?: string;
    segmentQuery?: string;
    sourceResourceId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
    videoResourceId: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-hls-tracks', tabId, payload),
  downloadHlsPlan: (tabId: string, payload: {
    ffmpegPath?: string;
    manualKeyBase64?: string;
    outputDirectoryPath?: string;
    plan: import('./service/embedded-browser/contracts/hls').EmbeddedBrowserHlsDownloadPlan;
    resourceId?: string;
    requestId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-hls-plan', tabId, payload),
  retryHlsPlanFailed: (tabId: string, payload: {
    onlyFailedFragments?: boolean;
    fragmentNumber?: number;
    requestId?: string;
  }) => ipcRenderer.invoke('embedded-browser:resource:retry-hls-plan-failed', tabId, payload),
  downloadMpdManifest: (tabId: string, payload: {
    ffmpegPath?: string;
    headers?: Record<string, string>;
    manifestUrl?: string;
    outputDirectoryPath?: string;
    resourceId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-mpd', tabId, payload),
  downloadMpdPlan: (tabId: string, payload: {
    ffmpegPath?: string;
    outputDirectoryPath?: string;
    plan: import('@/features/embedded-browser/resources/model/embedded-browser-mpd-manifest').EmbeddedBrowserMpdDownloadPlan;
    resourceId?: string;
    requestId?: string;
    selectedAudioRepresentationId?: string;
    selectedVideoRepresentationId?: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-mpd-plan', tabId, payload),
  downloadDirectFile: (tabId: string, payload: {
    headers?: Record<string, string>;
    outputDirectoryPath?: string;
    suggestedFileName?: string;
    url?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-direct-file', tabId, payload),
  downloadCapturedResource: (tabId: string, payload: {
    allowStream?: boolean;
    captureSave?: import('./service/embeddedBrowserMainTypes').CapturedResourceSaveRequest;
    outputDirectoryPath?: string;
    resourceId: string;
    suggestedFileName?: string;
    useSystemSaveDialog?: boolean;
  }) => ipcRenderer.invoke('embedded-browser:resource:download-captured', tabId, payload),
  reload: (tabId: string) => ipcRenderer.invoke('embedded-browser:reload', tabId),
  setCaptureFeature: (tabId: string, feature: import('./service/embedded-browser/contracts/captured-resource').CaptureFeature, enabled: boolean) => ipcRenderer.invoke('embedded-browser:resource:set-feature', tabId, feature, enabled),
  startDeepResourceCapture: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:start-deep-capture', tabId),
  reloadWithDeepSearch: (tabId: string, url: string) => ipcRenderer.invoke('embedded-browser:resource:reload-deep-search', tabId, url),
  startResourceCapture: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:start', tabId),
  stopResourceCapture: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:stop', tabId),
  clearCapturedResources: (tabId: string) => ipcRenderer.invoke('embedded-browser:resource:clear', tabId),
  openCapturedMediaPreview: (tabId: string, resourceId: string) => ipcRenderer.invoke('embedded-browser:resource:open-media-preview', tabId, resourceId),
  closeCapturedMediaPreview: (tabId: string, sessionId: string) => ipcRenderer.invoke('embedded-browser:resource:close-media-preview', tabId, sessionId),
  probeCapturedVideoSize: (tabId: string, resourceId: string, requestId: string) => ipcRenderer.invoke('embedded-browser:resource:probe-video-size', tabId, resourceId, requestId),
  cancelCapturedResourcePreview: (tabId: string, requestId: string) => ipcRenderer.invoke('embedded-browser:resource:cancel-preview', tabId, requestId),
  inspectCapturedResource: (tabId: string, resourceId: string, encoding: 'base64' | 'utf8', previewRequestId?: string) => (
    ipcRenderer.invoke('embedded-browser:resource:inspect', tabId, resourceId, encoding, previewRequestId)
  ),
  setBounds: (bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) =>
    ipcRenderer.invoke('embedded-browser:set-bounds', bounds, host),
  getCookies: (filter?: { domain?: string; name?: string; url?: string; path?: string }) =>
    ipcRenderer.invoke('embedded-browser:cookie:get', filter),
  removeCookie: (id: string) =>
    ipcRenderer.invoke('embedded-browser:cookie:remove', id),
  removeCookiesByDomain: (domain: string, ids: string[]) =>
    ipcRenderer.invoke('embedded-browser:cookie:remove-domain', domain, ids),
  removeAllCookies: () =>
    ipcRenderer.invoke('embedded-browser:cookie:remove-all'),
  getResourceCaptureRules: () =>
    ipcRenderer.invoke('embedded-browser:resource-capture-rules:get') as Promise<EmbeddedBrowserCaptureRuleSet>,
  updateResourceCaptureRules: (ruleSet: EmbeddedBrowserCaptureRuleSet) =>
    ipcRenderer.invoke('embedded-browser:resource-capture-rules:update', ruleSet) as Promise<EmbeddedBrowserCaptureRuleSet>,
  resetResourceCaptureRules: () =>
    ipcRenderer.invoke('embedded-browser:resource-capture-rules:reset') as Promise<EmbeddedBrowserCaptureRuleSet>,
  getExternalToolSettings: () =>
    ipcRenderer.invoke('embedded-browser:external-tools:get') as Promise<EmbeddedBrowserExternalToolSettings>,
  updateExternalToolSettings: (settings: EmbeddedBrowserExternalToolSettings) =>
    ipcRenderer.invoke('embedded-browser:external-tools:update', settings) as Promise<EmbeddedBrowserExternalToolSettings>,
  resetExternalToolSettings: () =>
    ipcRenderer.invoke('embedded-browser:external-tools:reset') as Promise<EmbeddedBrowserExternalToolSettings>,
  listEnabledExternalTools: () =>
    ipcRenderer.invoke('embedded-browser:external-tools:list-enabled') as Promise<EmbeddedBrowserExternalToolOption[]>,
  dispatchExternalTool: (toolKey: EmbeddedBrowserExternalToolKey, payload: EmbeddedBrowserExternalToolDispatchRequest) =>
    ipcRenderer.invoke('embedded-browser:external-tools:dispatch', toolKey, payload) as Promise<EmbeddedBrowserExternalToolReceipt>,
  listPasswords: () =>
    ipcRenderer.invoke('embedded-browser:password:list'),
  getDecryptedPassword: (id: string) =>
    ipcRenderer.invoke('embedded-browser:password:get-decrypted', id),
  saveCapturedCredential: (credentialRequestId: string) =>
    ipcRenderer.invoke('embedded-browser:password:save-captured', credentialRequestId),
  deletePassword: (id: string) =>
    ipcRenderer.invoke('embedded-browser:password:delete', id),
  deleteSitePasswords: (domain: string, ids: string[]) => ipcRenderer.invoke('embedded-browser:password:delete-site', domain, ids),
  deleteAllPasswords: () =>
    ipcRenderer.invoke('embedded-browser:password:delete-all'),
  blacklistDomain: (domain: string) =>
    ipcRenderer.invoke('embedded-browser:password:blacklist-domain', domain),
  listBlacklistedDomains: () => ipcRenderer.invoke('embedded-browser:password:list-blacklisted'),
  removeBlacklistedDomain: (domain: string) => ipcRenderer.invoke('embedded-browser:password:remove-blacklisted', domain),
  isBlacklistedDomain: (domain: string) =>
    ipcRenderer.invoke('embedded-browser:password:is-blacklisted', domain),
  autoFillPassword: (tabId: string, passwordId: string, documentId: string) =>
    ipcRenderer.invoke('embedded-browser:password:auto-fill', tabId, passwordId, documentId),
  onCredentialCaptured: (listener: (payload: EmbeddedBrowserCapturedCredentialEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EmbeddedBrowserCapturedCredentialEvent) => listener(payload);
    ipcRenderer.on('embedded-browser:credential-captured', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:credential-captured', wrapped);
  },
  onCredentialAutoFilled: (listener: (payload: EmbeddedBrowserAutoFilledEvent) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: EmbeddedBrowserAutoFilledEvent) => listener(payload);
    ipcRenderer.on('embedded-browser:credential-autofilled', wrapped);
    return () => ipcRenderer.removeListener('embedded-browser:credential-autofilled', wrapped);
  },
});

contextBridge.exposeInMainWorld('electronAppearance', {
  claim: (epoch: string) => ipcRenderer.invoke('appearance:claim', epoch),
  publish: (view: unknown) => ipcRenderer.invoke('appearance:publish', view),
  get: () => ipcRenderer.invoke('appearance:get'),
  subscribe: (listener: (view: import('../src/features/appearance/theme-view').ThemeView) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, view: import('../src/features/appearance/theme-view').ThemeView) => listener(view);
    ipcRenderer.on('appearance:changed', handler);
    return () => ipcRenderer.removeListener('appearance:changed', handler);
  },
});

type AccountPreferenceBridge = import('../src/shared/account-preference-bridge').AccountPreferenceBridge;
const accountPreferences: AccountPreferenceBridge = {
  bind: session => ipcRenderer.invoke('account-preferences:bind', session),
  save: (session, patch, selectionId) => ipcRenderer.invoke('account-preferences:save', session, patch, selectionId),
  subscribe(listener) {
    const receive = (_event: Electron.IpcRendererEvent, snapshot: import('../src/shared/account-preference-bridge').PreferenceSnapshot) => listener(snapshot);
    ipcRenderer.on('account-preferences:changed', receive);
    return () => ipcRenderer.removeListener('account-preferences:changed', receive);
  },
};
contextBridge.exposeInMainWorld('electronAccountPreferences', accountPreferences);

contextBridge.exposeInMainWorld('electronLanguage', {
  publish: (locale: import('../src/shared/i18n/locale').AppLocale) => ipcRenderer.invoke('language:publish', locale),
  observe: (listener: (snapshot: import('../src/service/i18n/desktop-language.api').DesktopLanguageSnapshot | null) => void) => {
    type Snapshot = import('../src/service/i18n/desktop-language.api').DesktopLanguageSnapshot;
    let disposed = false;
    let revision = -1;
    const receive = (snapshot: Snapshot) => {
      if (disposed || snapshot.revision <= revision) return;
      revision = snapshot.revision;
      listener(snapshot);
    };
    const onChange = (_event: Electron.IpcRendererEvent, snapshot: Snapshot) => receive(snapshot);
    ipcRenderer.on('language:changed', onChange);
    void ipcRenderer.invoke('language:get').catch(() => null).then((snapshot: Snapshot | null) => {
      if (snapshot) receive(snapshot);
      else if (!disposed && revision === -1) listener(null);
    });
    return () => {
      disposed = true;
      ipcRenderer.removeListener('language:changed', onChange);
    };
  },
});

contextBridge.exposeInMainWorld('electronPluginViewer', {
  available: process.platform === 'darwin',
  open: (input: import('../src/shared/plugin-viewer').PluginViewerOpen) => ipcRenderer.invoke('plugin-viewer:open', input),
  close: (id: string) => ipcRenderer.invoke('plugin-viewer:close', id),
  release: () => ipcRenderer.invoke('plugin-viewer:release'),
  layout: (id: string, bounds: Electron.Rectangle | null, workspaceWindowId?: string) => ipcRenderer.invoke('plugin-viewer:layout', id, bounds, workspaceWindowId),
  theme: (id: string, theme: import('../packages/plugin-sdk/index.js').ThemeSnapshot) => ipcRenderer.invoke('plugin-viewer:theme', id, theme),
  subscribe: (listener: (event: import('../src/shared/plugin-viewer').PluginViewerEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, value: import('../src/shared/plugin-viewer').PluginViewerEvent) => listener(value);
    ipcRenderer.on('plugin-viewer:event', handler);
    return () => ipcRenderer.removeListener('plugin-viewer:event', handler);
  },
});

contextBridge.exposeInMainWorld('electronPluginManagement', {
  catalog: () => ipcRenderer.invoke('plugin-management:catalog'),
  repairSettings: () => ipcRenderer.invoke('plugin-management:repair-settings'),
  choosePackage: () => ipcRenderer.invoke('plugin-management:choose'),
  commit: (ticket: string) => ipcRenderer.invoke('plugin-management:commit', ticket),
  discard: (ticket: string) => ipcRenderer.invoke('plugin-management:discard', ticket),
  action: (id: string, action: string) => ipcRenderer.invoke('plugin-management:action', id, action),
  safeMode: (enabled: boolean) => ipcRenderer.invoke('plugin-management:safe-mode', enabled),
  subscribe: (listener: (catalog: import('../src/shared/plugin-management').PluginCatalog) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, catalog: import('../src/shared/plugin-management').PluginCatalog) => listener(catalog);
    ipcRenderer.on('plugin-management:changed', handler);
    return () => ipcRenderer.removeListener('plugin-management:changed', handler);
  },
});

contextBridge.exposeInMainWorld('electronPluginCommands', {
  prepare: (input: import('../src/shared/plugins/manual-command.types').PluginCommandPrepareRequest) => ipcRenderer.invoke('plugin-commands:prepare', input),
  approve: (input: import('../src/shared/plugins/manual-command.types').PluginCommandExecutionRequest) => ipcRenderer.invoke('plugin-commands:approve', input),
  cancel: (input: import('../src/shared/plugins/manual-command.types').PluginCommandExecutionRequest) => ipcRenderer.invoke('plugin-commands:cancel', input),
  list: (input: import('../src/shared/plugins/manual-command.types').PluginCommandScope) => ipcRenderer.invoke('plugin-commands:list', input),
  reconcile: (input: import('../src/shared/plugins/manual-command.types').PluginCommandReconcileRequest) => ipcRenderer.invoke('plugin-commands:reconcile', input),
  release: (input: import('../src/shared/plugins/manual-command.types').PluginCommandScope) => ipcRenderer.invoke('plugin-commands:release', input),
  subscribe: (listener: (execution: import('../src/shared/plugins/manual-command.types').PluginCommandExecution) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, execution: import('../src/shared/plugins/manual-command.types').PluginCommandExecution) => listener(execution);
    ipcRenderer.on('plugin-commands:changed', wrapped);
    return () => ipcRenderer.removeListener('plugin-commands:changed', wrapped);
  },
  onFileAuthorityRequest: (listener: (request: AgentFileAuthorityRequestV1) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, request: AgentFileAuthorityRequestV1) => listener(request);
    ipcRenderer.on('plugin-commands:file-authority:requested', wrapped);
    return () => ipcRenderer.removeListener('plugin-commands:file-authority:requested', wrapped);
  },
  completeFileAuthority: (input: AgentFileAuthorityCompletionV1) => ipcRenderer.invoke('plugin-commands:file-authority:complete', input),
});


contextBridge.exposeInMainWorld('electronPluginWorkspace', {
  open: (input: import('../src/shared/plugins/workspace.types').PluginWorkspaceOpen) => ipcRenderer.invoke('plugin-workspace:open', input),
  close: (id: string) => ipcRenderer.invoke('plugin-workspace:close', id),
  release: () => ipcRenderer.invoke('plugin-workspace:release'),
  layout: (id: string, bounds: Electron.Rectangle | null) => ipcRenderer.invoke('plugin-workspace:layout', id, bounds),
  theme: (id: string, theme: import('../packages/plugin-sdk/index.js').ThemeSnapshot) => ipcRenderer.invoke('plugin-workspace:theme', id, theme),
  destination: (id: string, destination: import('../src/shared/plugins/workspace.types').PluginWorkspaceDestination | null) => ipcRenderer.invoke('plugin-workspace:destination', id, destination),
  subscribe: (listener: (event: import('../src/shared/plugins/workspace.types').PluginWorkspaceEvent) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, value: import('../src/shared/plugins/workspace.types').PluginWorkspaceEvent) => listener(value);
    ipcRenderer.on('plugin-workspace:event', handler);
    return () => ipcRenderer.removeListener('plugin-workspace:event', handler);
  },
});
