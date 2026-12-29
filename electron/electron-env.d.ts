/// <reference types="vite-plugin-electron/electron-env" />

declare const __OMNIFLOW_UPDATE_BASE_URL__: string
declare const __OMNIFLOW_API_BASE_URL__: string

declare namespace NodeJS {
  interface ProcessEnv {
    /**
     * The built directory structure
     *
     * ```tree
     * ├─┬─┬ dist
     * │ │ └── index.html
     * │ │
     * │ ├─┬ dist-electron
     * │ │ ├── main.js
     * │ │ └── preload.js
     * │
     * ```
     */
    APP_ROOT: string
    /** /dist/ or /public/ */
    VITE_PUBLIC: string
    /** Development-only one-shot HTTP fault, for example drop-response:/api/v1/nodes. */
    OMNIFLOW_HTTP_FAULT?: string
  }
}

// Used in Renderer process, expose in `preload.ts`
interface Window {
  electronChromeCollector?: import('../src/shared/chrome-collector').ChromeCollectorBridge;
  electronWorkspaceFileTransfer?: import('../src/shared/workspace-file-transfer').WorkspaceFileTransferBridge;
  electronWorkspaceTabWindows?: import('../src/shared/workspace-tab-window').WorkspaceTabWindowBridge;
  electronLibraryAccess?: import('../src/shared/library-access-lock').LibraryAccessLockBridge;
  electronPluginWorkspace: import('../src/shared/plugins/workspace.types').PluginWorkspaceBridge;
  electronPluginCommands: import('../src/shared/plugins/manual-command.types').PluginCommandsBridge;
  electronPluginManagement: import('../src/shared/plugin-management').PluginManagementBridge;
  electronPluginViewer: import('../src/shared/plugin-viewer').PluginViewerBridge;
  ipcRenderer: Pick<import('electron').IpcRenderer, 'on' | 'off' | 'send' | 'invoke'>

  electronAPI: import('../src/shared/video-tracks').VideoTrackBridge & {
    saveVideoSubtitle: (request: import('../src/shared/subtitle-tool').SubtitleToolRequest) => Promise<import('../src/shared/subtitle-tool').SubtitleToolResult>;
    cancelVideoSubtitle: (taskId: string) => Promise<void>;
    readLocalPreview: (path: string) => Promise<import('../src/shared/local-file-preview').LocalFilePreviewSource>;
    releaseLocalPreview: (url: string) => Promise<void>;
    getLocalEditorPath: (file: File) => string;
    saveLocalText: (url: string, original: string, content: string) => Promise<import('../src/shared/local-file-preview').LocalTextSaveResult>;
    saveLocalTextCopy: (url: string, content: string) => Promise<import('../src/shared/local-file-preview').LocalTextSaveResult | 'cancelled'>;
    pickLocalFiles: (windowId?: string) => Promise<string[]>;
    onOpenLocalFiles: (listener: (windowId: string) => void) => () => void;
    setLocalFileWindows: (ids: string[]) => void;
    pdfFileAction: (action: 'open' | 'save', source: string, fileName?: string) => Promise<'ok' | 'cancel'>;
    openTextFile: (options?: {
      filters?: Array<{
        name: string;
        extensions: string[];
      }>;
    }) => Promise<{
      canceled: boolean;
      content: string;
      filePath: string;
    }>;
    readLocalChromeBookmarks: () => Promise<{
      canceled: boolean;
      content: string;
      filePath: string;
    }>;
    readTextFile: (filePath: string) => Promise<{
      canceled: boolean;
      content: string;
      filePath: string;
    }>;
    writeTextFile: (filePath: string, content: string) => Promise<string>;
    pickUploadFiles: () => Promise<{
      canceled: boolean;
      files: Array<{
        name: string;
        size: number;
        localPath: string;
        relativePath: string;
      }>;
    }>;
    pickUploadFolders: () => Promise<{
      canceled: boolean;
      files: Array<{
        name: string;
        size: number;
        localPath: string;
        relativePath: string;
      }>;
    }>;
    getDroppedFilePath: (file: File) => string;
    collectDroppedUploadFiles: (files: File[]) => Promise<import('../src/shared/desktop-upload').DesktopUploadFileEntry[]>;
    pickDownloadDirectory: () => Promise<{
      canceled: boolean;
      directoryPath: string;
    }>;
    getDownloadDirectory: () => Promise<string>;
    saveDownloadFile: (defaultFileName: string, options?: {
      filters?: Array<{
        name: string;
        extensions: string[];
      }>;
    }) => Promise<{
      canceled: boolean;
      filePath: string;
    }>;
    pickAutoImportDirectory: () => Promise<{
      canceled: boolean;
      directoryPath: string;
    }>;
    ensureDirectory: (baseDirectory: string, relativePath: string) => Promise<string>;
    saveStagedDownloadFile: (stagedPath: string, targetFilePath: string) => Promise<string>;
    setDownloadConcurrency: (limit: number) => Promise<boolean>;
    downloadUrlToPath: (
      url: string,
      baseDirectory: string,
      relativePath: string,
      headers?: Record<string, string>,
    ) => Promise<string>;
    claimAutoImportFiles: (watchDirectory: string, maxFiles?: number) => Promise<{
      canceled: boolean;
      files: Array<{
        name: string;
        size: number;
        localPath: string;
        relativePath: string;
      }>;
    }>;
    cleanupAutoImportStagedFile: (stagedPath: string) => Promise<boolean>;
    createStagedTextFile: (fileName: string, content: string) => Promise<{
      filePath: string;
      size: number;
    }>;
    createStagedBinaryFile: (fileName: string, base64: string) => Promise<{
      filePath: string;
      size: number;
    }>;
    createTempImportDirectory: () => Promise<string>;
    getTempImportFileInfo: (filePath: string) => Promise<{
      filePath: string;
      name: string;
      size: number;
    }>;
    cleanupStagedTextFile: (stagedPath: string) => Promise<boolean>;
    cleanupTempImportPath: (targetPath: string) => Promise<boolean>;
    revealStagedMediaOutput: (filePath: string) => Promise<boolean>;
    fileTransferGetDownloadUrlEnvironment: () => Promise<import('@/features/file-transfer/model/file-transfer').FileTransferDownloadUrlEnvironment | null>;
    fileTransferRegisterInternalDropClaim: (input: {
      claimId: string;
      fileName: string;
    }) => void;
    fileTransferResolveDownloadUrlClaim: (input: {
      claimId: string;
      fileName: string;
      mimeType?: string;
      sourceUrl: string;
    }) => Promise<boolean>;
    fileTransferRejectDownloadUrlClaim: (input: {
      claimId: string;
      error: string;
      fileName?: string;
    }) => Promise<boolean>;
    getFfmpegStatus: () => Promise<import('../src/shared/media-ffmpeg').FfmpegRuntimeStatus>;
    installFfmpeg: () => Promise<import('../src/shared/media-ffmpeg').FfmpegRuntimeStatus>;
    openFfmpegDownloadPage: () => Promise<void>;
    reserveMediaStart: (intent: import('./service/embedded-browser/contracts/media-selection').WorkspaceMediaStart) => Promise<string>;
    releaseMediaStart: (id: string) => Promise<void>;
    processMediaFile: (payload: {
      startId?: string;
      libraryId?: number;
      inputFileName?: string;
      inputUrl: string;
      operation: 'extract-audio' | 'compress-video';
      outputDirectoryPath?: string;
    }) => Promise<{
      commandArgs?: string[];
      error?: string;
      ffmpegPath?: string;
      ok: boolean;
      outputPath?: string;
    }>;
    prepareImagePreview: (payload: {
      nodeId?: number;
      libraryId?: number;
      url: string;
      fileName?: string;
      ext?: string;
      mimeType?: string;
      fileSize?: number;
      sourceVersion?: string;
    }) => Promise<{
      ok: boolean;
      cacheKey?: string;
      error?: string;
      metadataRows: Array<{
        label: string;
        value: string;
      }>;
      originalSize?: number;
      previewDataUrl?: string;
      previewPath?: string;
      previewUrl?: string;
    }>;
    onViewerZoomShortcut: (listener: (payload: {
      action: 'zoom-in' | 'zoom-out' | 'reset';
      workspaceWindowId?: string;
    }) => void) => () => void;
    onUploadProgress: (listener: (payload: {
      uploadId: string;
      partNumber: number;
      uploadedBytes: number;
      totalBytes: number;
      percentage: number;
      speedBps: number;
    }) => void) => () => void;
    getStaticData: () => Promise<{
      totalStorage: number;
      cpuModel: string;
      totalMemoryGB: number;
    }>;
    fetch: (
      url: string,
      options?: any
    ) => Promise<{
      status: number;
      headers: Record<string, string | string[]>;
      body: any;
    }>;
    fetchBinary: (
      url: string,
      options?: import('../src/shared/binary-fetch').BinaryFetchOptions
    ) => Promise<{
      status: number;
      headers: Record<string, string | string[]>;
      base64: string;
      receivedBytes: number;
      truncated: boolean;
    }>;
    fetchBinaryAbort: (requestId: string) => Promise<boolean>;
    uploadPresignedPut: (args: import('../src/shared/upload-parts').PresignedFilePart) =>
      Promise<import('../src/shared/upload-parts').PresignedFileReceipt>;
    uploadAbort: (uploadId: string) => Promise<boolean>;
    uploadFormData: (
      url: string,
      filePath: string,
      formDataParams?: Record<string, string>,
      headers?: Record<string, string>,
      uploadId?: string,
    ) => Promise<{
      status: number;
      body: any;
    }>;
    uploadFormDataAbort: (uploadId: string) => Promise<boolean>;
  };

  electronAppUpdate?: {
    getState: () => Promise<import('@/features/app-update/types').AppUpdateSnapshot>;
    check: () => Promise<import('@/features/app-update/types').AppUpdateSnapshot>;
    download: () => Promise<import('@/features/app-update/types').AppUpdateSnapshot>;
    install: () => Promise<import('@/features/app-update/types').AppUpdateSnapshot>;
    onStateChange: (
      listener: (snapshot: import('@/features/app-update/types').AppUpdateSnapshot) => void,
    ) => () => void;
  };

  electronAIService?: {
    list: () => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    revealApiKey: (id: string) => Promise<string>;
    save: (
      input: import('@/features/ai-services/ai-service.types').AIServiceSaveInput,
    ) => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    setActive: (id: string) => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    reorder: (orderedIds: string[]) => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    duplicate: (id: string) => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    delete: (id: string) => Promise<import('@/features/ai-services/ai-service.types').AIServiceSnapshot>;
    listModels: (options?: { forceRefresh?: boolean }) => Promise<string[]>;
    getModelCapabilities: (model: string) => Promise<import('../src/shared/ai-fast-mode').AIServiceModelCapabilities>;
    beginRun: (
      profileId: string,
    ) => Promise<import('@/features/ai-services/ai-service.types').AIServiceRunSessionHandle>;
    endRun: (runSessionId: string) => Promise<boolean>;
    complete: (
      input: import('@/features/ai-services/ai-service.types').AIServiceCompletionInput,
    ) => Promise<string>;
  };

  electronAgentRendering?: {
    register: (input: import('@/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationInput) => Promise<import('@/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationToken>;
    unregister: (token: import('@/shared/computer-use/workspace-rendering-contract').WorkspaceRenderingRegistrationToken) => Promise<boolean>;
  };

  electronComputerControls?: {
    register: (input: import('@/shared/computer-use/first-party-control-contract').FirstPartyRegistrationInput) => Promise<import('@/shared/computer-use/first-party-control-contract').FirstPartyRegistrationToken>;
    unregister: (token: import('@/shared/computer-use/first-party-control-contract').FirstPartyRegistrationToken) => Promise<boolean>;
    complete: (response: import('@/shared/computer-use/first-party-control-contract').FirstPartyControlResponse) => Promise<boolean>;
    onRequest: (listener: (request: import('@/shared/computer-use/first-party-control-contract').FirstPartyControlRequest) => void) => () => void;
  };

  electronAgent?: {
    reconcilePluginOperation: (input: import('@/shared/agent/agent.types').AgentPluginOperationReconcileRequest) => Promise<import('@/shared/agent/agent.types').AgentToolActivitySnapshot>;
    importAttachment: (input: import('@/shared/agent/agent-attachments').AgentAttachmentImport) => Promise<import('@/shared/agent/agent-attachments').AgentAttachment>;
    discardAttachment: (input: import('@/shared/agent/agent-attachments').AgentAttachmentScope & { id: string }) => Promise<void>;
    previewAttachment: (input: import('@/shared/agent/agent-attachments').AgentAttachmentPreviewRequest) => Promise<string>;
    startChat: (
      input: import('@/shared/agent/agent.types').AgentChatRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentChatStartResult>;
    stopChat: (sessionId: string) => Promise<boolean>;
    releaseOwner: () => Promise<boolean>;
    getShellSettings: () => Promise<
      import('@/shared/agent/shell/agent-shell.types').AgentShellSettingsSnapshot
    >;
    updateShellPermissionMode: (
      permissionMode: import('@/shared/agent/shell/agent-shell.types').AgentShellPermissionMode,
    ) => Promise<import('@/shared/agent/shell/agent-shell.types').AgentShellSettingsSnapshot>;
    readShellLogPage: (
      input: import('@/shared/agent/shell/agent-shell.types').AgentShellLogPageRequestV1,
    ) => Promise<import('@/shared/agent/shell/agent-shell.types').AgentShellLogPageV1>;
    prepareFileChange: (
      input: import('@/shared/agent/agent-file-changes').AgentFileChangePrepareRequest,
    ) => Promise<boolean>;
    listFileChanges: (
      input: import('@/shared/agent/agent-file-changes').AgentFileChangeListRequest,
    ) => Promise<import('@/shared/agent/agent-file-changes').AgentFileChangeList>;
    readFileDiff: (
      input: import('@/shared/agent/agent-file-changes').AgentFileDiffRequest,
    ) => Promise<import('@/shared/agent/agent-file-changes').AgentFileDiffResult>;
    cancelFileDiff: (
      input: import('@/shared/agent/agent-file-changes').AgentFileDiffCancelRequest,
    ) => Promise<boolean>;
    completeFileAuthority: (
      input: import('@/shared/agent/agent.types').AgentFileAuthorityCompletionV1,
    ) => Promise<boolean>;
    resolveToolApproval: (
      input: import('@/shared/agent/agent.types').AgentToolApprovalDecisionRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentToolApprovalDecisionResult>;
    submitInteraction: (
      input: import('@/shared/agent/agent.types').AgentInteractionSubmissionRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentInteractionSubmissionResult>;
    completeToolPreparation: (
      input: import('@/shared/agent/agent.types').AgentToolPrepareCompletion,
    ) => Promise<boolean>;
    completeToolExecution: (
      input: import('@/shared/agent/agent.types').AgentToolExecutionCompletion,
    ) => Promise<boolean>;
    markToolExecutionCommitted: (
      input: import('@/shared/agent/agent.types').AgentToolExecutionCommit,
    ) => Promise<boolean>;
    reportToolExecutionProgress: (
      input: import('@/shared/agent/agent.types').AgentToolExecutionProgressRequest,
    ) => Promise<boolean>;
    inspectMedia: (
      input: import('@/shared/agent/agent.types').AgentMediaInspectionRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentToolResult>;
    extractMediaAudio: (
      input: import('@/shared/agent/agent.types').AgentMediaAudioExtractionRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentMediaAudioExtractionResult>;
    releaseMediaArtifact: (
      input: import('@/shared/agent/agent.types').AgentMediaArtifactReleaseRequest,
    ) => Promise<boolean>;
    saveMediaArtifact: (
      input: import('@/shared/agent/agent.types').AgentMediaArtifactSaveRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentMediaArtifactSaveResult>;
    uploadMediaArtifact: (
      input: import('@/shared/agent/agent.types').AgentMediaArtifactUploadRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentMediaArtifactUploadResult>;
    listSessions: (
      ownerScope: import('@/shared/agent/agent.types').AgentOwnerScope,
      libraryId: number,
      query?: string,
      cursor?: import('@/shared/agent/agent.types').AgentSessionCursor,
      filter?: import('@/shared/agent/agent-session-management').AgentSessionListFilter,
    ) => Promise<import('@/shared/agent/agent.types').AgentSessionPage>;
    getSession: (
      ownerScope: import('@/shared/agent/agent.types').AgentOwnerScope,
      libraryId: number,
      sessionId: string,
      includeArchived?: boolean,
    ) => Promise<import('@/shared/agent/agent.types').AgentSessionSnapshot>;
    renameSession: (
      ownerScope: import('@/shared/agent/agent.types').AgentOwnerScope,
      libraryId: number,
      sessionId: string,
      title: string,
    ) => Promise<import('@/shared/agent/agent.types').AgentSessionSummary>;
    deleteSession: (
      ownerScope: import('@/shared/agent/agent.types').AgentOwnerScope,
      libraryId: number,
      sessionId: string,
    ) => Promise<boolean>;
    listGroups: (owner: import('@/shared/agent/agent.types').AgentOwnerScope, libraryId: number) => Promise<import('@/shared/agent/agent-session-management').AgentSessionDirectorySummary>;
    verifyToolAccess: (input: import('@/shared/agent/agent.types').AgentToolAccessCheck) => Promise<boolean>;
    saveGroup: (owner: import('@/shared/agent/agent.types').AgentOwnerScope, libraryId: number, input: import('@/shared/agent/agent-session-management').AgentSessionGroupInput) => Promise<import('@/shared/agent/agent-session-management').AgentSessionGroup>;
    deleteGroup: (owner: import('@/shared/agent/agent.types').AgentOwnerScope, libraryId: number, groupId: string, revision: number) => Promise<boolean>;
    organizeSession: (owner: import('@/shared/agent/agent.types').AgentOwnerScope, libraryId: number, sessionId: string, input: import('@/shared/agent/agent-session-management').AgentSessionOrganizationInput) => Promise<import('@/shared/agent/agent.types').AgentSessionSummary>;
    archiveSession: (owner: import('@/shared/agent/agent.types').AgentOwnerScope, libraryId: number, sessionId: string, archived: boolean, revision: number) => Promise<import('@/shared/agent/agent.types').AgentSessionSummary>;
    listMemories: (
      ownerScope: import('@/shared/agent/agent.types').AgentOwnerScope,
      libraryId: number,
      query?: string,
      cursor?: import('@/shared/agent/agent.types').AgentMemoryCursor,
    ) => Promise<import('@/shared/agent/agent.types').AgentMemoryPage>;
    updateMemory: (
      input: import('@/shared/agent/agent.types').AgentMemoryUpdateRequest,
    ) => Promise<import('@/shared/agent/agent.types').AgentMemoryItem>;
    deleteMemory: (
      input: import('@/shared/agent/agent.types').AgentMemoryDeleteRequest,
    ) => Promise<boolean>;
    onEvent: (
      listener: (event: import('@/shared/agent/agent.types').AgentChatStreamEvent) => void,
    ) => () => void;
    onFileAuthorityRequest: (
      listener: (request: import('@/shared/agent/agent.types').AgentFileAuthorityRequestV1) => void,
    ) => () => void;
  };

  electronQQMusicLyrics?: {
    status: () => Promise<import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsStatus>;
    requestCacheAccess: () => Promise<import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsOperation<
      import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsStatus | null
    >>;
    search: (
      input: import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsSearchInput,
    ) => Promise<import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsOperation<
      import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsSong[]
    >>;
    preview: (
      songId: number,
    ) => Promise<import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsOperation<
      import('@/shared/qqmusic-lyrics/qqmusic-lyrics.types').QQMusicLyricsPreview
    >>;
  };

  electronAppearance?: {
    claim: (epoch: string) => Promise<boolean>;
    publish: (view: import('../src/features/appearance/theme-view').ThemeView) => Promise<boolean>;
    get: () => Promise<import('../src/features/appearance/theme-view').ThemeView | null>;
    subscribe: (listener: (view: import('../src/features/appearance/theme-view').ThemeView) => void) => () => void;
  };

  electronAccountPreferences?: import('../src/shared/account-preference-bridge').AccountPreferenceBridge;

  electronLanguage?: {
    publish: (locale: import('../src/shared/i18n/locale').AppLocale) => Promise<boolean>;
    observe: (listener: (snapshot: import('../src/service/i18n/desktop-language.api').DesktopLanguageSnapshot | null) => void) => () => void;
  };

  electronWindow: {
    setEditorsActive?: (active: boolean, localEdits?: boolean) => void;
    onFlushDrafts?: (flush: () => Promise<boolean>) => () => void;
    setUploadActive?: (active: boolean) => void;
    newWorkspace?: (libraryId?: number) => Promise<boolean>;
    onClosePrimaryTabs?: (listener: () => void) => () => void;
    platform: 'darwin' | 'win32' | 'linux' | 'unknown';
    minimize: () => void;
    maximize: () => void;
    close: () => void;
    activate: (temporaryOnTop?: boolean) => Promise<boolean>;
    setThemeSource: (source: 'light' | 'dark' | 'system') => void;
    getFullScreen: () => Promise<boolean>;
    onFullScreenChange: (listener: (fullScreen: boolean) => void) => () => void;
  };

  electronDirectoryMenu?: import('../src/shared/directory-menu').NativeDirectoryMenuBridge;

  electronOverlay: {
    onMediaHubAction(listener: (request: import('../src/shared/media-hub-overlay').MediaHubActionRequest) => void): () => void;
    open: <T = unknown>(type: string, props: unknown, requestId?: string) => Promise<T>;
    update: (requestId: string, props: unknown) => Promise<boolean>;
    cancel: (requestId: string) => Promise<boolean>;
    openWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserDownloadsOverlayProps) => Promise<import('../src/service/overlay/types').BrowserDownloadsOverlayResult>;
    updateWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserDownloadsOverlayProps) => Promise<boolean>;
    cancelWorkspaceDownloads: (host: BrowserWorkspaceHost, id: string) => Promise<boolean>;
    openWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserSiteInfoOverlayProps) => Promise<import('../src/service/overlay/types').BrowserSiteInfoOverlayResult>;
    updateWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserSiteInfoOverlayProps) => Promise<boolean>;
    cancelWorkspaceSiteInfo: (host: BrowserWorkspaceHost, id: string) => Promise<boolean>;
    openWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserBookmarkSavedProps) => Promise<import('../src/service/overlay/types').BrowserBookmarkSavedResult>;
    updateWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string, props: import('../src/service/overlay/types').BrowserBookmarkSavedProps) => Promise<boolean>;
    cancelWorkspaceBookmarkSaved: (host: BrowserWorkspaceHost, id: string) => Promise<boolean>;
    openWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string, props: import('../src/shared/browser-library-picker').BrowserLibraryPickerProps) => Promise<import('../src/shared/browser-library-picker').BrowserLibraryPickerResult>;
    updateWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string, props: import('../src/shared/browser-library-picker').BrowserLibraryPickerProps) => Promise<boolean>;
    cancelWorkspaceLibraryPicker: (host: BrowserWorkspaceHost, id: string) => Promise<boolean>;
    onLibraryPickerAction: (listener: (attempt: import('../src/shared/browser-library-picker').PickerActionAttempt) => void) => () => void;
    replyLibraryPickerAction: (host: BrowserWorkspaceHost | undefined, reply: import('../src/shared/browser-library-picker').PickerActionResponse) => Promise<boolean>;
    onUploadProviderCheck: (listener: (attempt: import('../src/shared/upload-confirm-overlay').UploadProviderCheckAttempt) => void) => () => void;
    replyUploadProviderCheck: (reply: import('../src/shared/upload-confirm-overlay').UploadProviderCheckReply) => Promise<boolean>;
  };

  electronOverlayHost: {
    sendMediaHubAction(request: import('../src/shared/media-hub-overlay').MediaHubActionRequest): Promise<boolean>;
    onShow: (listener: (spec: { requestId: string; type: string; props: unknown }) => void) => () => void;
    onDismissFromMain: (listener: (payload: { requestId: string }) => void) => () => void;
    onUpdate: (listener: (payload: { requestId: string; props: unknown }) => void) => () => void;
    resolve: (requestId: string, result: unknown) => void;
    dismiss: (requestId: string, reason?: string) => void;
    requestLibraryPickerAction: (request: import('../src/shared/browser-library-picker').PickerActionRequest) => Promise<import('../src/shared/browser-library-picker').BrowserLibraryPickerReply>;
    checkUploadProvider: (request: import('../src/shared/upload-confirm-overlay').UploadProviderCheckRequest) => Promise<import('../src/shared/upload-confirm-overlay').UploadProviderCheckResult>;
    reportReady: () => void;
  };

  electronSystemVideo?: {
    open: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowOpenPayload) => Promise<boolean>;
    close: () => Promise<boolean>;
    play: () => Promise<boolean>;
    pause: () => Promise<boolean>;
    seek: (time: number) => Promise<boolean>;
    setPresentation: (presentation: import('./service/systemVideoWindowTypes').SystemVideoPresentation) => Promise<boolean>;
    onTrack: (listener: (direction: 'previous' | 'next') => void) => () => void;
    onState: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowStatePayload) => void) => () => void;
    onClosed: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowStatePayload | null) => void) => () => void;
  };

  electronSystemVideoHost?: {
    onInit: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowInitPayload) => void) => () => void;
    onCopy: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCopy) => void) => () => void;
    changeTrack: (direction: 'previous' | 'next') => void;
    onCommand: (listener: (payload: import('./service/systemVideoWindowTypes').SystemVideoWindowCommandPayload) => void) => () => void;
    reportReady: () => void;
    reportState: (payload: {
      currentTime: number;
      duration: number;
      isPlaying: boolean;
      volume: number;
      muted: boolean;
      ended: boolean;
    }) => void;
    close: () => void;
  };
}

type EmbeddedBrowserCookie = import('./service/embeddedBrowserCookieService').EmbeddedBrowserCookie;
type EmbeddedBrowserCookieFilter = import('./service/embeddedBrowserCookieService').EmbeddedBrowserCookieFilter;

type EmbeddedBrowserSavedPasswordEntry = {
  id: string;
  domain: string;
  username: string;
  pageUrl: string;
  createdAt: number;
  updatedAt: number;
};

type EmbeddedBrowserCapturedCredentialEvent = {
  update: boolean
  credentialRequestId: string;
  domain: string;
  username: string;
  pageUrl: string;
  tabId: string;
};

type EmbeddedBrowserAutoFilledEvent = {
  documentId: string;
  tabId: string;
  domain: string;
  filledUsername: string;
  alternatives: Array<{ id: string; username: string }>;
};

type EmbeddedBrowserBounds = import('../src/shared/browser-workspace-host').EmbeddedBrowserBounds;

type EmbeddedBrowserCapturedResourceMergeResponse = {
  cancelled?: boolean;
  error?: string;
  ffmpegPath?: string;
  ok: boolean;
  outputPath?: string;
};

type EmbeddedBrowserCatchToolkitState = import('./service/embeddedBrowserCatchToolkitPageBridge').EmbeddedBrowserCatchToolkitStatePayload;

type BrowserWorkspaceHost = import('../src/shared/browser-workspace-host').BrowserWorkspaceHost;

interface Window {
  electronBrowserMedia: import('../src/shared/browser-media').BrowserMediaBridge;
  electronEmbeddedBrowser: import('./service/embedded-browser/contracts/captured-resource').BufferedLibraryBridge & {
    processMediaSelection: (request: import('./service/embedded-browser/contracts/media-selection').WorkspaceMediaSelectionRequest) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    toolbarMenu: import('../src/shared/directory-menu').BrowserToolbarMenuBridge;
    siteSecurity: import('../src/shared/browser-site-security').BrowserSiteSecurityBridge;
    addressPopup: import('../src/shared/browser-address-popup').BrowserAddressPopupBridge;
    history: import('../src/shared/browser-history').BrowserHistoryBridge;
    onOpenWebUrl: (listener: (payload: { url: string }) => void) => () => void;
    onPageTab: (listener: (event: import('../src/shared/browser-page-tab').BrowserPageTabEvent) => void) => () => void;
    setMemorySaver: (settings: import('../src/shared/tab-memory-saver').BrowserMemorySaverSettings, visibleTabs: string[]) => Promise<void>;
    getRecommendedTransferBufferMiB: () => Promise<number>;
    setTransferBufferMiB: (limitMiB: number | null) => Promise<void>;
    getPagePrivateBytes: (tabId: string) => Promise<number | null>;
    activateTab: (tabId: string | null, host?: BrowserWorkspaceHost) => Promise<void>;
    acknowledgeDownloadHandoff: (downloadId: string) => Promise<boolean>;
    stageCaptureStream: (id: string) => Promise<boolean>;
    sendCaptureStreamPart: (ticket: import('./service/embedded-browser/contracts/capture-upload').CaptureStreamTicket) => Promise<import('./service/embedded-browser/contracts/capture-upload').CaptureStreamReply>;
    keepCaptureUploadQueued: (id: string) => Promise<boolean>;
    sendCaptureUploadParts: (batch: import('./service/embedded-browser/contracts/capture-upload').CaptureUploadBatch) => Promise<import('./service/embedded-browser/contracts/capture-upload').CapturePartReceipt[]>;
    cancelDownload: (downloadId: string) => Promise<boolean>;
    listActiveDownloads: () => Promise<import('./service/embedded-browser/processing/native-download-session').NativeDownloadSessionPayload[]>;
    cleanupDownloadFile: (tempPath: string) => Promise<boolean>;
    clearCapturedResources: (tabId: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    openCapturedMediaPreview: import('./service/embedded-browser/processing/captured-media-preview').CapturedMediaPreviewBridge['openCapturedMediaPreview'];
    closeCapturedMediaPreview: import('./service/embedded-browser/processing/captured-media-preview').CapturedMediaPreviewBridge['closeCapturedMediaPreview'];
    probeCapturedVideoSize: (tabId: string, resourceId: string, requestId: string) => Promise<{ width: number; height: number } | null>;
    cancelCapturedResourcePreview: (tabId: string, requestId: string) => Promise<number>;
    inspectCapturedResource: (tabId: string, resourceId: string, encoding: 'base64' | 'utf8', previewRequestId?: string) => Promise<{
      body: string;
      contentType?: string;
      finalUrl?: string;
      encoding: 'base64' | 'utf8';
      receivedBytes: number;
      resource: Omit<import('./service/embedded-browser/contracts/captured-resource').CapturedResourceProjection, 'context'>;
      status: number;
      truncated: boolean;
    }>;
    reserveTaskStart: (tabId: string, requestId: string) => Promise<void>;
    releaseTaskStart: (tabId: string, requestId: string) => Promise<void>;
    closeLibrary: (libraryId: number) => Promise<number>;
    closeAll: () => Promise<void>;
    closeTab: (tabId: string) => Promise<void>;
    deactivate: (host?: BrowserWorkspaceHost) => Promise<void>;
    exportCapturedResource: (tabId: string, resourceId: string) => Promise<boolean>;
    goBack: (tabId: string) => Promise<void>;
    goForward: (tabId: string) => Promise<void>;
    listCapturedResources: (tabId: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    listDownloadHandoff: () => Promise<Array<{
      downloadId: string;
      expiresAt?: number;
      error?: string;
      fileName: string;
      mimeType?: string;
      pageUrl?: string;
      receivedBytes: number;
      state: 'completed';
      tabId?: string;
      tempPath: string;
      totalBytes: number;
      url: string;
    }>>;
    listHlsTaskSnapshots: (tabId: string) => Promise<import('./service/embeddedBrowserMainTypes').EmbeddedBrowserHlsTaskEventPayload[]>;
    listDashTaskSnapshots: (tabId: string) => Promise<import('./service/embeddedBrowserMainTypes').EmbeddedBrowserDashTaskEventPayload[]>;
    navigate: (tabId: string, url: string, host?: BrowserWorkspaceHost) => Promise<void>;
    onLibraryFileDropResult: (
      listener: (payload: import('@/features/file-transfer/model/file-transfer').LibraryFileBrowserDropResult) => void,
    ) => () => void;
    stagePageDrag: (
      input: import('@/features/file-transfer/model/browser-drag-transfer').EmbeddedBrowserStagePageDragRequest,
    ) => Promise<import('@/features/file-transfer/model/browser-drag-transfer').EmbeddedBrowserStagedPageDragFile[]>;
    openCapturedResource: (tabId: string, resourceId: string) => Promise<boolean>;
    readCapturedResource: (tabId: string, resourceId: string) => Promise<{
      base64: string;
      fileName: string;
      manifestBaseUrl?: string;
      pageUrl?: string;
      mimeType?: string;
      streamType?: 'audio' | 'video';
    } | null>;
    saveCapturedResource: (tabId: string, payload: {
      resourceId?: string;
      suggestedFileName?: string;
    }) => Promise<{
      cancelled?: boolean;
      error?: string;
      ok: boolean;
      outputPath?: string;
    }>;
    mergeCapturedMseResources: (tabId: string, payload: import('./service/embeddedBrowserMainTypes').EmbeddedBrowserCapturedResourceMergePayload) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    transcodeCapturedResource: (tabId: string, payload: {
      startId?: string;
      ffmpegPath?: string;
      outputDirectoryPath?: string;
      outputFormat?: string;
      resourceId?: string;
      suggestedFileName?: string;
      useSystemSaveDialog?: boolean;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    openHlsPreview: import('./service/embedded-browser/contracts/hls-preview').HlsPreviewBridge['openHlsPreview']
    readHlsPreview: import('./service/embedded-browser/contracts/hls-preview').HlsPreviewBridge['readHlsPreview']
    closeHlsPreview: import('./service/embedded-browser/contracts/hls-preview').HlsPreviewBridge['closeHlsPreview']
    inspectHlsSelection: (tabId: string, payload: { resourceId: string; variantUrl?: string; audioRenditionUrl?: string }) =>
      Promise<import('./service/embedded-browser/contracts/hls').HlsSelectionInspection>;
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
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    startHlsRecording: (
      tabId: string,
      payload: import('./service/embeddedBrowserMainTypes').EmbeddedBrowserHlsRecordingStartPayload,
    ) => Promise<import('./service/embeddedBrowserMainTypes').EmbeddedBrowserHlsRecordingStartResponse>;
    stopHlsRecording: (tabId: string, payload: {
      requestId?: string;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    discardHlsRecording: (tabId: string, payload: {
      requestId?: string;
    }) => Promise<{
      error?: string;
      ok: boolean;
    }>;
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
    }) => Promise<{
      cancelled?: boolean;
      error?: string;
      ok: boolean;
      requestId?: string;
    }>;
    stopDashRecording: (tabId: string, payload: {
      requestId?: string;
    }) => Promise<import('./service/embeddedBrowserMainTypes').EmbeddedBrowserDashRecordingStopResponse>;
    discardDashRecording: (tabId: string, payload: {
      requestId?: string;
    }) => Promise<{
      error?: string;
      ok: boolean;
    }>;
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
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    downloadHlsPlan: (tabId: string, payload: {
      ffmpegPath?: string;
      manualKeyBase64?: string;
      outputDirectoryPath?: string;
      plan: import('./service/embedded-browser/contracts/hls').EmbeddedBrowserHlsDownloadPlan;
      resourceId?: string;
      requestId?: string;
      suggestedFileName?: string;
      useSystemSaveDialog?: boolean;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    retryHlsPlanFailed: (tabId: string, payload: {
      onlyFailedFragments?: boolean;
      fragmentNumber?: number;
      requestId?: string;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    downloadMpdManifest: (tabId: string, payload: {
      ffmpegPath?: string;
      headers?: Record<string, string>;
      manifestUrl?: string;
      outputDirectoryPath?: string;
      resourceId?: string;
      suggestedFileName?: string;
      useSystemSaveDialog?: boolean;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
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
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    downloadDirectFile: (tabId: string, payload: {
      headers?: Record<string, string>;
      outputDirectoryPath?: string;
      suggestedFileName?: string;
      url?: string;
      useSystemSaveDialog?: boolean;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    downloadCapturedResource: (tabId: string, payload: {
      allowStream?: boolean;
      captureSave?: import('./service/embeddedBrowserMainTypes').CapturedResourceSaveRequest;
      outputDirectoryPath?: string;
      resourceId: string;
      suggestedFileName?: string;
      useSystemSaveDialog?: boolean;
    }) => Promise<EmbeddedBrowserCapturedResourceMergeResponse>;
    getCatchToolkitState: (tabId: string) => Promise<EmbeddedBrowserCatchToolkitState | null>;
    updateCatchToolkitState: (
      tabId: string,
      payload: Partial<EmbeddedBrowserCatchToolkitState>,
    ) => Promise<EmbeddedBrowserCatchToolkitState | null>;
    clearCatchMediaCache: (tabId: string) => Promise<boolean>;
    clearCacheAndReload: (tabId: string) => Promise<boolean>;
    resetPageStorageAndReload: (tabId: string) => Promise<boolean>;
    pickCatchMediaPlayer: (tabId: string, picking?: boolean) => Promise<boolean>;
    restartCatchMediaCapture: (tabId: string) => Promise<boolean>;
    openMappedFile: (tabId: string, pageUrl: string, sourceUrl: string, fileName: string, host?: BrowserWorkspaceHost) => Promise<void>;
    resolveFavicon: (payload: { iconUrl?: string; pageUrl?: string }) => Promise<{
      dataUrl: string;
      iconUrl: string;
    }>;
    onStateChange: (
      listener: (payload: import('./service/embedded-browser/contracts/tab-state').EmbeddedBrowserStatePayload) => void,
    ) => () => void;
    onDownload: (listener: (payload: import('./service/embedded-browser/processing/native-download-session').NativeDownloadSessionPayload) => void) => () => void;
    onHlsRetryReleased: (listener: (payload: { tabId: string; requestId: string }) => void) => () => void;
    onHlsTask: (
      listener: (payload: import('./service/embeddedBrowserMainTypes').EmbeddedBrowserHlsTaskEventPayload) => void,
    ) => () => void;
    onDashTask: (
      listener: (payload: import('./service/embeddedBrowserMainTypes').EmbeddedBrowserDashTaskEventPayload) => void,
    ) => () => void;
    onResourceStateChange: (
      listener: (payload: import('./service/embedded-browser/contracts/captured-resource').ResourceStateChange) => void,
    ) => () => void;
    openTab: (tabId: string, url?: string, host?: BrowserWorkspaceHost) => Promise<void>;
    reload: (tabId: string) => Promise<void>;
    setBounds: (bounds: EmbeddedBrowserBounds, host?: BrowserWorkspaceHost) => Promise<void>;
    setCaptureFeature: (tabId: string, feature: import('./service/embedded-browser/contracts/captured-resource').CaptureFeature, enabled: boolean) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    startDeepResourceCapture: (tabId: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    reloadWithDeepSearch: (tabId: string, url: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').DeepSearchReloadResult>;
    startResourceCapture: (tabId: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    stopResourceCapture: (tabId: string) => Promise<import('./service/embedded-browser/contracts/captured-resource').ResourceStateSnapshot | null>;
    getCookies: (filter?: EmbeddedBrowserCookieFilter) => Promise<EmbeddedBrowserCookie[]>;
    removeCookie: (id: string) => Promise<void>;
    removeCookiesByDomain: (domain: string, ids: string[]) => Promise<void>;
    removeAllCookies: () => Promise<void>;
    getResourceCaptureRules: () => Promise<import('./service/embedded-browser/contracts/capture-settings').EmbeddedBrowserCaptureRuleSet>;
    updateResourceCaptureRules: (
      ruleSet: import('./service/embedded-browser/contracts/capture-settings').EmbeddedBrowserCaptureRuleSet,
    ) => Promise<import('./service/embedded-browser/contracts/capture-settings').EmbeddedBrowserCaptureRuleSet>;
    resetResourceCaptureRules: () => Promise<import('./service/embedded-browser/contracts/capture-settings').EmbeddedBrowserCaptureRuleSet>;
    getExternalToolSettings: () => Promise<import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolSettings>;
    updateExternalToolSettings: (
      settings: import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolSettings,
    ) => Promise<import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolSettings>;
    resetExternalToolSettings: () => Promise<import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolSettings>;
    listEnabledExternalTools: () => Promise<import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolOption[]>;
    dispatchExternalTool: (
      toolKey: import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolKey,
      payload: import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolDispatchRequest,
    ) => Promise<import('@/features/embedded-browser/external-tools/model/embedded-browser-external-tools').EmbeddedBrowserExternalToolReceipt>;
    listPasswords: () => Promise<EmbeddedBrowserSavedPasswordEntry[]>;
    getDecryptedPassword: (id: string) => Promise<string>;
    saveCapturedCredential: (credentialRequestId: string) => Promise<EmbeddedBrowserSavedPasswordEntry>;
    deletePassword: (id: string) => Promise<boolean>;
    deleteSitePasswords: (domain: string, ids: string[]) => Promise<void>;
    deleteAllPasswords: () => Promise<void>;
    blacklistDomain: (domain: string) => Promise<void>;
    listBlacklistedDomains: () => Promise<string[]>;
    removeBlacklistedDomain: (domain: string) => Promise<void>;
    isBlacklistedDomain: (domain: string) => Promise<boolean>;
    autoFillPassword: (tabId: string, passwordId: string, documentId: string) => Promise<{ username: string } | null>;
    onCredentialCaptured: (listener: (payload: EmbeddedBrowserCapturedCredentialEvent) => void) => () => void;
    onCredentialAutoFilled: (listener: (payload: EmbeddedBrowserAutoFilledEvent) => void) => () => void;
  };
}
