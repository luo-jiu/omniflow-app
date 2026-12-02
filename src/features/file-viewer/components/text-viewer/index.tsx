import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useViewerZoomShortcuts } from '@/hooks/useViewerZoomShortcuts';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { editorAppearanceExtension } from '@/features/appearance/editor-theme';
import { useContext, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Input, Modal, Toast } from '@douyinfe/semi-ui';
import CodeMirror from '@uiw/react-codemirror';
import { Code2, Eye } from 'lucide-react';
import OutlineIcon from '@/components/ui/outline-icon';
import { keymap, EditorView, type ViewUpdate } from '@codemirror/view';
import { EditorState, type Extension } from '@codemirror/state';
import { foldGutter, indentUnit } from '@codemirror/language';
import { useTheme } from '@/hooks/useTheme';
import {
  fetchNodeDetailById,
  getFileLink,
  uploadLocalPathAndCreateNode,
} from '@/features/file-explorer/services/file.api';
import { useFileViewer } from '@/hooks/useFileViewer';
import { refreshDirectoryInTree } from '@/features/file-explorer/services/tree-locate';
import { runtimeLogger } from '@/utils/runtimeLogger';
import { validateWindowsLikeFileName } from '@/utils/windowsFileName';
import {
  createViewerDraftKey,
  createViewerResourceKey,
  useViewerSession,
  viewerDraftStore,
  ViewerDraftStoreError,
  type ViewerDraftKey,
  type ViewerDraftRecord,
  type ViewerResourceKey,
  type ViewerSessionAdapter,
} from '@/features/file-viewer/session';
import {
  TextViewerSaveAsContent,
  TextViewerSaveAsModalStyle,
  TextViewerWrapper,
} from './style';
import { resolveTextEditorLanguage } from './language';
import MarkdownDocument from './markdown-document';
import { saveTextContentToDesktop } from './text-viewer-local-save';
import {
  createTextContentRevision,
  DEFAULT_TEXT_INDENT_SIZE,
  parseTextViewerSessionSnapshot,
  TEXT_VIEWER_SESSION_ESTIMATED_BYTES,
  TEXT_VIEWER_SESSION_SCHEMA_VERSION,
  type TextIndentSize,
  type TextViewerSessionSnapshot,
} from './text-viewer-session';
import { resolveTextSaveFeedback, saveTextWithRevision, TextFileConflictError } from './text-viewer-save';
import { notifyLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { API_CONFIG } from '@/config/api';
import { openTextEditLease, textEditLockName } from '@/features/file-viewer/services/text-edit-lease';
import { readTextResource } from '@/service/request/read-text-resource';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';

interface TextViewerProps {
  accountScope: string | null;
  active?: boolean;
  contentRevision: string | null;
  fileName?: string | null;
  libraryId: number | null;
  nodeId: number | null;
  reloadToken?: number;
  tabId: string;
  url: string;
}

interface DraftRecoveryState {
  conflict: boolean;
  draft: ViewerDraftRecord;
  remoteContent: string;
  remoteRevision: string;
}

type ViewerZoomShortcutAction = 'zoom-in' | 'zoom-out' | 'reset';

const MIN_FONT_SIZE = 12;
const MAX_FONT_SIZE = 32;
const DEFAULT_FONT_SIZE = 15;
const FONT_SIZE_STEP = 1;
const DRAFT_WRITE_DEBOUNCE_MS = 700;
const TEXT_EDITOR_BASIC_SETUP = {
  lineNumbers: true,
  foldGutter: false,
  highlightActiveLineGutter: true,
  highlightActiveLine: true,
  bracketMatching: true,
  closeBrackets: true,
  indentOnInput: true,
} as const;
const TEXT_EDITOR_FOLD_GUTTER = foldGutter({
  markerDOM(open) {
    const marker = document.createElement('span');
    marker.className = 'text-viewer-fold-marker';
    marker.dataset.open = String(open);
    marker.title = open ? '折叠代码' : '展开代码';

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 10 10');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', 'M3.4 1.6 6.6 5 3.4 8.4');
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.25');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
    marker.append(svg);
    return marker;
  },
});
const HIGHLIGHT_SOURCE_LABEL = {
  lezer: '官方语法高亮',
  legacy: '兼容语法高亮',
  plain: '纯文本',
} as const;

interface CursorPosition {
  column: number;
  line: number;
}

function clampFontSize(size: number): number {
  return Math.min(Math.max(Math.round(size), MIN_FONT_SIZE), MAX_FONT_SIZE);
}

function normalizeProvidedRevision(value: string | null): string | null {
  const normalized = String(value || '').trim();
  return normalized && normalized.length <= 512 ? normalized : null;
}

function resolveLineEnding(content: string): 'CRLF' | 'CR' | 'LF' {
  if (content.includes('\r\n')) return 'CRLF';
  if (content.includes('\r')) return 'CR';
  return 'LF';
}

function normalizeEditorContent(content: string): string {
  // CodeMirror's onChange uses doc.toString(), which joins lines with LF.
  return content.replace(/\r\n?/gu, '\n');
}

function readCursorPosition(view: EditorView): CursorPosition {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  return {
    column: head - line.from + 1,
    line: line.number,
  };
}

const TextViewer: React.FC<TextViewerProps> = ({
  accountScope,
  active = true,
  contentRevision,
  fileName,
  libraryId,
  nodeId,
  reloadToken = 0,
  tabId,
  url,
}) => {
  const { resolvedTheme } = useTheme();
  const { window: inputWindow } = useWorkspaceViewerInput();
  const { updateFileTabResource } = useFileViewer();
  const [content, setContent] = useState<string | null>(null);
  const [cursorPosition, setCursorPosition] = useState<CursorPosition>({ column: 1, line: 1 });
  const [draftRecovery, setDraftRecovery] = useState<DraftRecoveryState | null>(null);
  const [draftPreview, setDraftPreview] = useState(false);
  const [isDiscardingDraft, setIsDiscardingDraft] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [indentSize, setIndentSize] = useState<TextIndentSize>(DEFAULT_TEXT_INDENT_SIZE);
  const [isDirty, setIsDirty] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [lineEnding, setLineEnding] = useState<'CRLF' | 'CR' | 'LF'>('LF');
  const [saveAsDraftName, setSaveAsDraftName] = useState('');
  const [saveAsVisible, setSaveAsVisible] = useState(false);
  const saveAsInputId = useId();
  const saveInFlightRef = useRef(false);
  const downloadInFlightRef = useRef(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [markdownSourceMode, setMarkdownSourceMode] = useState(false);
  const contentRef = useRef('');
  const baseEditorContentRef = useRef('');
  const bufferIdentityRef = useRef<ViewerResourceKey | null>(null);
  const bufferLoadGenerationRef = useRef(0);
  const draftRecoveryRef = useRef<DraftRecoveryState | null>(null);
  const draftHydratingRef = useRef(false);
  const discardInFlightRef = useRef(false);
  const draftErrorShownRef = useRef(false);
  const draftKeyRef = useRef<ViewerDraftKey | null>(null);
  const draftPersistedRef = useRef(true);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const draftWriteGenerationRef = useRef<number | null>(null);
  const editGenerationRef = useRef(0);
  const editorViewRef = useRef<EditorView | null>(null);
  const fontSizeRef = useRef(DEFAULT_FONT_SIZE);
  const indentSizeRef = useRef<TextIndentSize>(DEFAULT_TEXT_INDENT_SIZE);
  const isAliveRef = useRef(true);
  const isDirtyRef = useRef(false);
  const latestSessionSnapshotRef = useRef<TextViewerSessionSnapshot | null>(null);
  const loadedUrlRef = useRef('');
  const baseContentRevisionRef = useRef<string | null>(null);
  const pendingContentRef = useRef<string | null>(null);
  const pendingSessionHydrationRef = useRef(false);
  const pendingSessionSnapshotRef = useRef<TextViewerSessionSnapshot | null>(null);
  const notifyRetentionChangedRef = useRef<() => boolean>(() => false);
  const retentionPinnedRef = useRef(false);
  const restoreFrameRef = useRef<number | null>(null);
  const sessionCaptureFrameRef = useRef<number | null>(null);
  const wordWrapRef = useRef(false);
  fontSizeRef.current = fontSize;
  indentSizeRef.current = indentSize;
  wordWrapRef.current = wordWrap;

  const resourceIdentity = useMemo<ViewerResourceKey | null>(() => {
    if (!accountScope || libraryId == null) return null;
    return createViewerResourceKey({
      accountScope,
      libraryId,
      nodeId,
      viewerKind: 'text',
    });
  }, [accountScope, libraryId, nodeId]);
  // The lease follows the existing on-disk draft identity so older drafts remain recoverable.
  const leaseName = textEditLockName(resourceIdentity);
  const writerRef = useRef<string | null>(null);
  const [lease, setLease] = useState<{ name: string; writer: boolean } | null>(null);
  const requestEdit = useRef<() => void>(() => {});
  const leasePending = leaseName !== null && lease?.name !== leaseName;
  const readOnlyPeer = leaseName !== null && (leasePending || !lease?.writer);
  const resourceIdentityRef = useRef(resourceIdentity);
  resourceIdentityRef.current = resourceIdentity;
  const canUseEditorContent = active && content !== null && !isLoading && !errorMessage;
  useEffect(() => { setSaveAsVisible(false); }, [active, resourceIdentity]);
  const isMarkdown = /\.(md|markdown)$/iu.test(String(fileName || ''));
  useEffect(() => { setMarkdownSourceMode(false); }, [resourceIdentity, fileName]);

  const syncRetentionPin = useCallback(() => {
    const nextPinned = isDirtyRef.current && !draftPersistedRef.current;
    if (nextPinned === retentionPinnedRef.current) return;
    retentionPinnedRef.current = nextPinned;
    notifyRetentionChangedRef.current();
  }, []);

  const setDraftPersistedState = useCallback((persisted: boolean) => {
    draftPersistedRef.current = persisted;
    syncRetentionPin();
  }, [syncRetentionPin]);

  const setDirtyState = useCallback((dirty: boolean) => {
    isDirtyRef.current = dirty;
    syncRetentionPin();
    if (isAliveRef.current) setIsDirty(dirty);
  }, [syncRetentionPin]);

  const setEditorContent = useCallback((value: string, dirty: boolean) => {
    pendingContentRef.current = value;
    contentRef.current = value;
    setLineEnding(resolveLineEnding(value));
    setContent(value);
    setDirtyState(dirty);
  }, [setDirtyState]);

  const updateDraftRecovery = useCallback((recovery: DraftRecoveryState | null) => {
    draftRecoveryRef.current = recovery;
    setDraftRecovery(recovery);
    setDraftPreview(false);
  }, []);

  const clearDraftTimer = useCallback(() => {
    if (draftTimerRef.current == null) return;
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = null;
  }, []);

  const reportDraftFailure = useCallback((error: unknown) => {
    runtimeLogger.error('文本草稿写入失败:', error);
    setDraftPersistedState(false);
    if (isAliveRef.current && !draftErrorShownRef.current) {
      draftErrorShownRef.current = true;
      Toast.error('草稿无法持久化，请及时保存文件');
    }
  }, [setDraftPersistedState]);

  const flushDraft = useCallback(async () => {
    clearDraftTimer();
    // An unresolved recovery owns the persisted slot. Previewing either version
    // must never replace or delete it, including inactive/unmount flushes.
    if (draftRecoveryRef.current || draftHydratingRef.current) return true;
    const identity = bufferIdentityRef.current;
    const bufferLease = textEditLockName(identity);
    if (bufferLease && writerRef.current !== bufferLease) return true;
    if (!isDirtyRef.current && draftPersistedRef.current) return true;
    if (!identity) {
      if (!isDirtyRef.current) return true;
      reportDraftFailure(new Error('Text draft requires a stable resource identity and revision'));
      return false;
    }
    for (;;) {
      const draftKey = draftKeyRef.current;
      const generation = editGenerationRef.current;
      const dirty = isDirtyRef.current;
      if (dirty && !draftKey) {
        reportDraftFailure(new Error('Text draft requires a stable resource identity and revision'));
        return false;
      }
      try {
        if (dirty) {
          await viewerDraftStore.writeDraft(draftKey!, contentRef.current, {
            writeGeneration: draftWriteGenerationRef.current,
          });
        } else {
          // Undo to the saved baseline also removes any older persisted draft.
          await viewerDraftStore.deleteDraft(identity);
        }
        if (bufferIdentityRef.current !== identity || draftRecoveryRef.current) return true;
        if (generation !== editGenerationRef.current || draftKeyRef.current !== draftKey) continue;
        setDraftPersistedState(true);
        draftErrorShownRef.current = false;
        return true;
      } catch (error) {
        if (error instanceof ViewerDraftStoreError && error.code === 'draft-invalidated') return true;
        if (bufferIdentityRef.current === identity && generation === editGenerationRef.current) {
          reportDraftFailure(error);
        }
        return false;
      }
    }
  }, [clearDraftTimer, reportDraftFailure, setDraftPersistedState]);

  useEffect(() => {
    if (!leaseName) return;
    let mounted = true;
    const handle = openTextEditLease(leaseName, {
      canHandOff: () => !isDirtyRef.current && draftPersistedRef.current && !draftRecoveryRef.current
        && !saveInFlightRef.current && !discardInFlightRef.current && !draftHydratingRef.current,
      flush: flushDraft,
      changed: writer => {
        if (!mounted) return;
        if (writer) writerRef.current = leaseName;
        else if (writerRef.current === leaseName) writerRef.current = null;
        setLease(previous => previous?.name === leaseName && previous.writer === writer ? previous : { name: leaseName, writer });
      },
      busy: () => Toast.info('另一窗口正在编辑，请先保存修改或关闭该标签页'),
    });
    requestEdit.current = handle.request;
    return () => { mounted = false; handle.close(); };
  }, [leaseName, flushDraft]);

  const scheduleDraftFlush = useCallback(() => {
    clearDraftTimer();
    draftTimerRef.current = setTimeout(() => {
      draftTimerRef.current = null;
      void flushDraft();
    }, DRAFT_WRITE_DEBOUNCE_MS);
  }, [clearDraftTimer, flushDraft]);

  const captureTextSessionSnapshot = useCallback((): TextViewerSessionSnapshot => {
    const view = editorViewRef.current;
    let nextSnapshot = latestSessionSnapshotRef.current ?? {
      fontSize: fontSizeRef.current,
      indentSize: indentSizeRef.current,
      wordWrap: wordWrapRef.current,
      selectionAnchor: 0,
      selectionHead: 0,
      topLine: 1,
      topLineOffset: 0,
      scrollTop: 0,
      scrollLeft: 0,
    };
    if (view) {
      const selection = view.state.selection.main;
      const scrollTop = Math.max(view.scrollDOM.scrollTop, 0);
      const scrollLeft = Math.max(view.scrollDOM.scrollLeft, 0);
      let topLine = 1;
      let topLineOffset = 0;
      try {
        const block = view.lineBlockAtHeight(scrollTop);
        topLine = view.state.doc.lineAt(block.from).number;
        topLineOffset = Math.max(scrollTop - block.top, 0);
      } catch {
        // Raw scroll offsets remain the fallback when CodeMirror has not measured layout yet.
      }
      nextSnapshot = {
        fontSize: fontSizeRef.current,
        indentSize: indentSizeRef.current,
        wordWrap: wordWrapRef.current,
        selectionAnchor: selection.anchor,
        selectionHead: selection.head,
        topLine,
        topLineOffset,
        scrollTop,
        scrollLeft,
      };
    } else {
      nextSnapshot = {
        ...nextSnapshot,
        fontSize: fontSizeRef.current,
        indentSize: indentSizeRef.current,
        wordWrap: wordWrapRef.current,
      };
    }
    latestSessionSnapshotRef.current = nextSnapshot;
    return nextSnapshot;
  }, []);

  const applySessionSnapshotToEditor = useCallback((snapshot: TextViewerSessionSnapshot) => {
    const view = editorViewRef.current;
    if (!view) return;
    const docLength = view.state.doc.length;
    const anchor = Math.min(snapshot.selectionAnchor, docLength);
    const head = Math.min(snapshot.selectionHead, docLength);
    view.dispatch({ selection: { anchor, head } });
    if (restoreFrameRef.current != null) cancelAnimationFrame(restoreFrameRef.current);
    restoreFrameRef.current = requestAnimationFrame(() => {
      restoreFrameRef.current = requestAnimationFrame(() => {
        restoreFrameRef.current = null;
        const currentView = editorViewRef.current;
        if (!currentView) return;
        const lineNumber = Math.min(snapshot.topLine, currentView.state.doc.lines);
        let scrollTop = snapshot.scrollTop;
        try {
          const line = currentView.state.doc.line(lineNumber);
          const block = currentView.lineBlockAt(line.from);
          scrollTop = Math.max(block.top + snapshot.topLineOffset, 0);
        } catch {
          // Keep the raw scrollTop fallback.
        }
        currentView.scrollDOM.scrollTop = scrollTop;
        currentView.scrollDOM.scrollLeft = snapshot.scrollLeft;
      });
    });
  }, []);

  const restoreTextSessionSnapshot = useCallback((payload: TextViewerSessionSnapshot) => {
    const snapshot = parseTextViewerSessionSnapshot(payload);
    if (!snapshot) return;
    const normalized = {
      ...snapshot,
      fontSize: clampFontSize(snapshot.fontSize),
    };
    latestSessionSnapshotRef.current = normalized;
    pendingSessionSnapshotRef.current = normalized;
    pendingSessionHydrationRef.current = true;
    fontSizeRef.current = normalized.fontSize;
    indentSizeRef.current = normalized.indentSize;
    wordWrapRef.current = normalized.wordWrap;
    setFontSize(normalized.fontSize);
    setIndentSize(normalized.indentSize);
    setWordWrap(normalized.wordWrap);
    applySessionSnapshotToEditor(normalized);
  }, [applySessionSnapshotToEditor]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<TextViewerSessionSnapshot>>(() => ({
    transferBlockReason: () => isDirtyRef.current || saveInFlightRef.current || draftRecoveryRef.current || draftHydratingRef.current
      ? '请先保存或处理草稿，再移动此页' : null,
    capture: captureTextSessionSnapshot,
    restore: restoreTextSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => TEXT_VIEWER_SESSION_ESTIMATED_BYTES,
    getPinReasons: () => (
      isDirtyRef.current && !draftPersistedRef.current ? ['dirty'] : []
    ),
  }), [captureTextSessionSnapshot, restoreTextSessionSnapshot]);

  const {
    capture: captureSessionSnapshot,
    notifyRetentionChanged,
  } = useViewerSession({
    accountScope,
    active,
    adapter: sessionAdapter,
    contentRevision: null,
    libraryId,
    nodeId,
    reloadToken,
    schemaVersion: TEXT_VIEWER_SESSION_SCHEMA_VERSION,
    tabId,
    viewerKind: 'text',
  });
  notifyRetentionChangedRef.current = notifyRetentionChanged;

  const scheduleSessionCapture = useCallback(() => {
    if (sessionCaptureFrameRef.current != null) return;
    sessionCaptureFrameRef.current = requestAnimationFrame(() => {
      sessionCaptureFrameRef.current = null;
      captureSessionSnapshot();
    });
  }, [captureSessionSnapshot]);

  useEffect(() => {
    const editor = editorViewRef.current;
    if (editor && inputWindow?.document && editor.root !== inputWindow.document) editor.setRoot(inputWindow.document);
  }, [inputWindow]);

  const handleEditorCreate = useCallback((view: EditorView) => {
    editorViewRef.current = view;
    const snapshot = pendingSessionSnapshotRef.current;
    if (snapshot) applySessionSnapshotToEditor(snapshot);
    setCursorPosition(readCursorPosition(view));
  }, [applySessionSnapshotToEditor]);

  const handleEditorUpdate = useCallback((update: ViewUpdate) => {
    if (update.selectionSet || update.docChanged) {
      const nextPosition = readCursorPosition(update.view);
      setCursorPosition((previous) => (
        previous.line === nextPosition.line && previous.column === nextPosition.column
          ? previous
          : nextPosition
      ));
    }
    if (update.selectionSet || update.viewportChanged || update.geometryChanged) {
      scheduleSessionCapture();
    }
  }, [scheduleSessionCapture]);

  useEffect(() => {
    if (!url || leasePending) return;
    const providedRevision = normalizeProvidedRevision(contentRevision);
    const loadKey = `${readOnlyPeer ? 'readonly:' : ''}${url}::${reloadToken}::${providedRevision ?? ''}`;
    if (loadedUrlRef.current === loadKey) return;
    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);

    (async () => {
      try {
        // Preserve the latest in-memory draft before an external reload replaces the buffer.
        if (bufferIdentityRef.current && !(await flushDraft())) {
          if (!cancelled) Toast.warning('草稿暂时无法保存，已保留当前编辑内容');
          return;
        }
        if (cancelled) return;
        draftHydratingRef.current = true;
        const remoteContent = url.startsWith('data:text/plain;')
          ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
            Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), char => char.charCodeAt(0)),
          )
          : await readTextResource(url);
        let contentHashRevision: string | null = null;
        try {
          contentHashRevision = await createTextContentRevision(remoteContent);
        } catch (error) {
          runtimeLogger.warn('创建文本内容 revision 失败，草稿恢复将降级:', error);
        }
        const remoteRevision = providedRevision && !providedRevision.startsWith('sha256:')
          ? providedRevision
          : (contentHashRevision ?? providedRevision);
        if (cancelled) return;
        baseContentRevisionRef.current = contentHashRevision;
        baseEditorContentRef.current = normalizeEditorContent(remoteContent);
        bufferIdentityRef.current = resourceIdentity;
        bufferLoadGenerationRef.current += 1;
        editGenerationRef.current += 1;
        updateDraftRecovery(null);
        loadedUrlRef.current = loadKey;
        const currentDraftKey = resourceIdentity && remoteRevision
          ? createViewerDraftKey(resourceIdentity, remoteRevision)
          : null;
        draftKeyRef.current = currentDraftKey;
        draftWriteGenerationRef.current = resourceIdentity
          ? viewerDraftStore.getWriteGeneration(resourceIdentity)
          : null;
        setEditorContent(remoteContent, false);
        setDraftPersistedState(true);
        draftErrorShownRef.current = false;

        if (readOnlyPeer || !resourceIdentity || !currentDraftKey || !remoteRevision) return;
        try {
          const draft = await viewerDraftStore.readLatest(resourceIdentity);
          if (cancelled || !draft) return;
          if (normalizeEditorContent(draft.content) === baseEditorContentRef.current) {
            await viewerDraftStore.deleteDraft(resourceIdentity);
            return;
          }
          if (cancelled) return;
          updateDraftRecovery({
            conflict: draft.key.contentRevision !== remoteRevision,
            draft,
            remoteContent,
            remoteRevision,
          });
        } catch (error) {
          runtimeLogger.error('文本草稿读取失败:', error);
          if (!cancelled) Toast.error('草稿恢复不可用，请及时保存文件');
        }
      } catch (error: any) {
        if (!cancelled) {
          runtimeLogger.error('文本文件加载失败:', error);
          setErrorMessage('文件加载失败');
        }
      } finally {
        if (!cancelled) {
          draftHydratingRef.current = false;
          setIsLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    contentRevision,
    leasePending,
    readOnlyPeer,
    flushDraft,
    reloadToken,
    resourceIdentity,
    setDraftPersistedState,
    setEditorContent,
    updateDraftRecovery,
    url,
  ]);

  useEffect(() => {
    if (pendingSessionHydrationRef.current) {
      const expected = pendingSessionSnapshotRef.current;
      if (expected && (
        clampFontSize(fontSize) !== expected.fontSize
        || indentSize !== expected.indentSize
        || wordWrap !== expected.wordWrap
      )) {
        return;
      }
      pendingSessionHydrationRef.current = false;
    }
    captureSessionSnapshot();
  }, [captureSessionSnapshot, fontSize, indentSize, wordWrap]);

  useEffect(() => {
    if (!active) void flushDraft();
  }, [active, flushDraft]);

  useEffect(() => {
    const handlePageHide = () => {
      void flushDraft();
      captureSessionSnapshot();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [captureSessionSnapshot, flushDraft]);

  useEffect(() => {
    isAliveRef.current = true;
    return () => {
      isAliveRef.current = false;
      clearDraftTimer();
      void flushDraft();
      if (restoreFrameRef.current != null) cancelAnimationFrame(restoreFrameRef.current);
      if (sessionCaptureFrameRef.current != null) cancelAnimationFrame(sessionCaptureFrameRef.current);
      editorViewRef.current = null;
    };
  }, [clearDraftTimer, flushDraft]);

  const handleSave = useCallback(async () => {
    if ((leaseName && writerRef.current !== leaseName) || !nodeId || !canUseEditorContent || !isDirtyRef.current || draftRecoveryRef.current || isSaving || saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setIsSaving(true);
    clearDraftTimer();
    const savedContent = contentRef.current;
    const savedEditorContent = normalizeEditorContent(savedContent);
    const saveIdentity = resourceIdentityRef.current;
    const saveLoadGeneration = bufferLoadGenerationRef.current;
    try {
      let savedRevision: string | null = null;
      try {
        savedRevision = await createTextContentRevision(savedContent);
      } catch (error) {
        runtimeLogger.warn('创建已保存文本 revision 失败:', error);
      }
      const { detail, savedNode } = await saveTextWithRevision({
        nodeId, libraryId: Number(libraryId), content: savedContent, baseRevision: baseContentRevisionRef.current,
        assertCurrent: () => {
          if (!isAliveRef.current || resourceIdentityRef.current !== saveIdentity
            || bufferLoadGenerationRef.current !== saveLoadGeneration) throw new Error('文件或账号环境已变化，未继续保存');
        },
      });
      const savedNodeId = Number(savedNode?.id || nodeId);
      if (!isAliveRef.current || resourceIdentityRef.current !== saveIdentity
        || bufferLoadGenerationRef.current !== saveLoadGeneration) {
        refreshDirectoryInTree(detail.parentId);
        return;
      }
      const identity = saveIdentity;
      baseContentRevisionRef.current = savedRevision;
      baseEditorContentRef.current = savedEditorContent;
      editGenerationRef.current += 1;
      if (identity) {
        draftKeyRef.current = savedRevision ? createViewerDraftKey(identity, savedRevision) : null;
      }
      setDirtyState(normalizeEditorContent(contentRef.current) !== savedEditorContent);
      setDraftPersistedState(false);
      let draftCleanupFailed = false;
      if (identity) {
        try {
          await viewerDraftStore.deleteDraft(identity);
        } catch (error) {
          draftCleanupFailed = true;
          runtimeLogger.error('清理已保存文本草稿失败:', error);
        }
        if (!isAliveRef.current || resourceIdentityRef.current !== saveIdentity
          || bufferLoadGenerationRef.current !== saveLoadGeneration) {
          refreshDirectoryInTree(detail.parentId);
          return;
        }
      }
      const editedDuringSave = normalizeEditorContent(contentRef.current) !== savedEditorContent;
      let followUpDraftPersisted = true;
      if (editedDuringSave) {
        followUpDraftPersisted = await flushDraft();
      } else {
        setDirtyState(false);
        setDraftPersistedState(true);
        draftErrorShownRef.current = false;
      }
      if (!isAliveRef.current || resourceIdentityRef.current !== saveIdentity
        || bufferLoadGenerationRef.current !== saveLoadGeneration) {
        refreshDirectoryInTree(detail.parentId);
        return;
      }
      refreshDirectoryInTree(detail.parentId);
      const feedback = resolveTextSaveFeedback({
        draftCleanupFailed,
        editedDuringSave,
        followUpDraftPersisted,
      });
      if (feedback.level === 'warning') {
        Toast.warning(feedback.message);
      } else {
        Toast.success(feedback.message);
      }
      try {
        const newUrl = await getFileLink(savedNodeId, detail.libraryId);
        if (
          newUrl
          && isAliveRef.current
          && resourceIdentityRef.current === saveIdentity
          && bufferLoadGenerationRef.current === saveLoadGeneration
        ) {
          loadedUrlRef.current = `${newUrl}::${reloadToken}::${savedRevision ?? ''}`;
          updateFileTabResource(tabId, {
            contentRevision: savedRevision,
            expectedNodeId: savedNodeId,
            fileUrl: newUrl,
          });
        }
      } catch {
        // URL 刷新失败不影响保存成功。
      }
    } catch (error: any) {
      runtimeLogger.error('文本保存失败:', error);
      if (isAliveRef.current && resourceIdentityRef.current === saveIdentity) {
        Toast.error(error?.message || '保存失败');
        scheduleDraftFlush();
        if (error instanceof TextFileConflictError && accountScope && libraryId) {
          notifyLibraryFileContentChanged({ accountScope, backendScope: API_CONFIG.BASE_URL, libraryId, nodeId });
        }
      }
    } finally {
      saveInFlightRef.current = false;
      if (isAliveRef.current) setIsSaving(false);
    }
  }, [
    canUseEditorContent,
    leaseName,
    accountScope,
    libraryId,
    clearDraftTimer,
    flushDraft,
    isSaving,
    nodeId,
    reloadToken,
    scheduleDraftFlush,
    setDraftPersistedState,
    setDirtyState,
    tabId,
    updateFileTabResource,
  ]);

  const handleOpenSaveAs = useCallback(() => {
    if (!nodeId || !canUseEditorContent || isSaving) return;
    setSaveAsDraftName(String(fileName || '').trim() || '未命名.txt');
    setSaveAsVisible(true);
  }, [canUseEditorContent, fileName, isSaving, nodeId]);

  const handleSaveAs = useCallback(async () => {
    if (!nodeId || !canUseEditorContent || isSaving || saveInFlightRef.current) return;
    const normalizedName = saveAsDraftName.trim();
    const validation = validateWindowsLikeFileName(normalizedName);
    if (!validation.valid) {
      Toast.warning(validation.message);
      return;
    }
    saveInFlightRef.current = true;
    setIsSaving(true);
    const savedContent = contentRef.current;
    const saveIdentity = resourceIdentityRef.current;
    try {
      const detail = await fetchNodeDetailById(nodeId);
      const staged = await window.electronAPI.createStagedTextFile(normalizedName, savedContent);
      try {
        await uploadLocalPathAndCreateNode(staged.filePath, detail.parentId, detail.libraryId, {
          conflictPolicy: 'auto_rename',
        });
        Toast.success('已另存为新文件');
        refreshDirectoryInTree(detail.parentId);
        if (isAliveRef.current && resourceIdentityRef.current === saveIdentity) setSaveAsVisible(false);
      } finally {
        await window.electronAPI.cleanupStagedTextFile(staged.filePath).catch(() => false);
      }
    } catch (error: any) {
      runtimeLogger.error('另存为失败:', error);
      Toast.error(error?.message || '另存为失败');
    } finally {
      saveInFlightRef.current = false;
      if (isAliveRef.current) setIsSaving(false);
    }
  }, [canUseEditorContent, isSaving, nodeId, saveAsDraftName]);

  const handleDownload = useCallback(async () => {
    if (!canUseEditorContent || isDownloading || downloadInFlightRef.current) return;
    downloadInFlightRef.current = true;
    setIsDownloading(true);
    try {
      const savedPath = await saveTextContentToDesktop(
        window.electronAPI,
        String(fileName || '').trim() || '未命名.txt',
        contentRef.current,
      );
      if (savedPath) Toast.success('已保存到本地');
    } catch (error: any) {
      runtimeLogger.error('文本下载失败:', error);
      Toast.error(error?.message || '下载失败');
    } finally {
      downloadInFlightRef.current = false;
      if (isAliveRef.current) setIsDownloading(false);
    }
  }, [canUseEditorContent, fileName, isDownloading]);

  const handleRestoreDraft = useCallback(() => {
    if ((leaseName && writerRef.current !== leaseName) || !draftRecovery || discardInFlightRef.current) return;
    // Restoring is an explicit choice to continue from this latest file version.
    // The original remote body remains untouched until a separate save succeeds.
    draftKeyRef.current = resourceIdentity
      ? createViewerDraftKey(resourceIdentity, draftRecovery.remoteRevision) : null;
    editGenerationRef.current += 1;
    setEditorContent(draftRecovery.draft.content, true);
    updateDraftRecovery(null);
    setDraftPersistedState(false);
    scheduleDraftFlush();
    draftErrorShownRef.current = false;
  }, [leaseName, draftRecovery, resourceIdentity, scheduleDraftFlush, setDraftPersistedState, setEditorContent, updateDraftRecovery]);

  const handlePreviewDraft = useCallback(() => {
    if ((leaseName && writerRef.current !== leaseName) || !draftRecovery || discardInFlightRef.current) return;
    const nextPreview = !draftPreview;
    setEditorContent(nextPreview ? draftRecovery.draft.content : draftRecovery.remoteContent, false);
    setDraftPreview(nextPreview);
  }, [leaseName, draftPreview, draftRecovery, setEditorContent]);

  const handleDiscardDraft = useCallback(async () => {
    if ((leaseName && writerRef.current !== leaseName) || !draftRecovery || !resourceIdentity || discardInFlightRef.current) return;
    const recovery = draftRecovery;
    const identity = resourceIdentity;
    discardInFlightRef.current = true;
    setIsDiscardingDraft(true);
    try {
      await viewerDraftStore.deleteDraft(identity);
      if (!isAliveRef.current || resourceIdentityRef.current !== identity || draftRecoveryRef.current !== recovery) return;
      draftKeyRef.current = createViewerDraftKey(identity, recovery.remoteRevision);
      editGenerationRef.current += 1;
      setEditorContent(recovery.remoteContent, false);
      setDraftPersistedState(true);
      draftErrorShownRef.current = false;
      updateDraftRecovery(null);
    } catch (error) {
      runtimeLogger.error('放弃文本草稿失败:', error);
      if (isAliveRef.current && resourceIdentityRef.current === identity) Toast.error('草稿删除失败，请重试');
    } finally {
      discardInFlightRef.current = false;
      if (isAliveRef.current) setIsDiscardingDraft(false);
    }
  }, [leaseName, draftRecovery, resourceIdentity, setDraftPersistedState, setEditorContent, updateDraftRecovery]);

  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  const handleSaveAsRef = useRef(handleOpenSaveAs);
  handleSaveAsRef.current = handleOpenSaveAs;

  const applyViewerZoomShortcut = useCallback((action: ViewerZoomShortcutAction) => {
    if (!active) return;
    if (action === 'zoom-in') {
      setFontSize((previous) => clampFontSize(previous + FONT_SIZE_STEP));
      return;
    }
    if (action === 'zoom-out') {
      setFontSize((previous) => clampFontSize(previous - FONT_SIZE_STEP));
      return;
    }
    setFontSize(DEFAULT_FONT_SIZE);
  }, [active]);

  useViewerZoomShortcuts(active, applyViewerZoomShortcut);

  const saveKeymap = useMemo(
    () => keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          handleSaveRef.current();
          return true;
        },
      },
      {
        key: 'Mod-Shift-s',
        run: () => {
          handleSaveAsRef.current();
          return true;
        },
      },
      {
        key: 'Mod-=',
        run: () => {
          setFontSize((previous) => clampFontSize(previous + FONT_SIZE_STEP));
          return true;
        },
      },
      {
        key: 'Mod-+',
        run: () => {
          setFontSize((previous) => clampFontSize(previous + FONT_SIZE_STEP));
          return true;
        },
      },
      {
        key: 'Mod--',
        run: () => {
          setFontSize((previous) => clampFontSize(previous - FONT_SIZE_STEP));
          return true;
        },
      },
      {
        key: 'Mod-0',
        run: () => {
          setFontSize(DEFAULT_FONT_SIZE);
          return true;
        },
      },
    ]),
    [],
  );

  const appearance = useContext(AppearanceViewContext);
  const appearanceExtension = useMemo(() => appearance ? editorAppearanceExtension(appearance) : [], [appearance]);
  const fontTheme = useMemo(
    () => EditorView.theme({
      '&': {
        fontFamily: "'JetBrains Mono', monospace",
        fontSize: `${fontSize}px`,
        fontVariantLigatures: 'none',
        fontFeatureSettings: '"liga" 0, "calt" 0',
      },
      '.cm-content, .cm-foldGutter': {
        fontSize: `${fontSize}px`,
        lineHeight: '1.65',
      },
      '.cm-content': {
        fontFamily: "'JetBrains Mono', monospace",
        fontVariantLigatures: 'none',
        fontFeatureSettings: '"liga" 0, "calt" 0',
      },
      '.cm-gutters': {
        fontSize: `${Math.max(fontSize - 2, 11)}px`,
      },
    }),
    [fontSize],
  );

  const wrapExtension = useMemo(
    () => (wordWrap ? EditorView.lineWrapping : []),
    [wordWrap],
  );
  const indentExtension = useMemo(
    () => [indentUnit.of(' '.repeat(indentSize)), EditorState.tabSize.of(indentSize)],
    [indentSize],
  );
  const textLanguage = useMemo(() => resolveTextEditorLanguage(fileName), [fileName]);
  const extensions = useMemo(() => {
    const nextExtensions: Extension[] = [saveKeymap, fontTheme, wrapExtension, indentExtension, TEXT_EDITOR_FOLD_GUTTER];
    if (textLanguage.extension) nextExtensions.push(textLanguage.extension);
    return nextExtensions;
  }, [fontTheme, indentExtension, saveKeymap, textLanguage, wrapExtension]);

  const handleChange = useCallback((value: string) => {
    if (pendingContentRef.current !== null) {
      const pendingContent = pendingContentRef.current;
      pendingContentRef.current = null;
      if (value === pendingContent) {
        contentRef.current = value;
        return;
      }
    }
    if (draftRecoveryRef.current || (leaseName && writerRef.current !== leaseName)) return;
    contentRef.current = value;
    setLineEnding('LF');
    setContent(value);
    editGenerationRef.current += 1;
    setDirtyState(value !== baseEditorContentRef.current);
    setDraftPersistedState(false);
    scheduleDraftFlush();
  }, [leaseName, scheduleDraftFlush, setDirtyState, setDraftPersistedState]);

  if (!active && content === null) return null;

  return (
    <>
      <TextViewerSaveAsModalStyle />
      <TextViewerWrapper data-text-viewer aria-busy={isLoading || undefined}>
      {active && readOnlyPeer && !leasePending && !errorMessage && (
        <section className="draft-recovery-bar" aria-label="其他窗口正在编辑">
          <span role="status">此文件已在另一窗口打开，当前只读。</span>
          <Button size="small" theme="borderless" onClick={() => requestEdit.current()}>在此窗口编辑</Button>
        </section>
      )}
      {active && !readOnlyPeer && draftRecovery && !isLoading && !errorMessage ? (
        <section className="draft-recovery-bar" aria-label="草稿恢复">
          <div className="draft-recovery-copy" role="status">
            <strong>{draftRecovery.conflict ? '文件已更新，未保存草稿仍保留' : '发现未保存草稿'}</strong>
            <span>
              当前只读查看{draftPreview ? '草稿' : '最新文件'}，可以下载或另存为。
              {draftRecovery.conflict ? '恢复草稿后，只有再次保存才会更新文件。' : '选择恢复草稿后继续编辑。'}
            </span>
          </div>
          <div className="draft-recovery-actions">
            <Button size="small" theme="borderless" disabled={isDiscardingDraft} onClick={handlePreviewDraft}>
              {draftPreview ? '查看最新文件' : '查看草稿'}
            </Button>
            <Button size="small" theme="borderless" disabled={isDiscardingDraft} onClick={handleRestoreDraft}>
              恢复草稿
            </Button>
            <Button size="small" theme="borderless" loading={isDiscardingDraft} disabled={isDiscardingDraft}
              onClick={() => void handleDiscardDraft()}>
              使用最新文件
            </Button>
          </div>
        </section>
      ) : null}
      {isLoading ? (
        <div className="editor-stage" />
      ) : errorMessage ? (
        <div className="state-error">{errorMessage}</div>
      ) : isMarkdown && !markdownSourceMode ? (
        <div className="markdown-stage">
          <MarkdownDocument>{content ?? ''}</MarkdownDocument>
        </div>
      ) : (
        <div className="editor-stage">
          <CodeMirror
            value={content ?? ''}
            height="100%"
            theme={appearance ? appearanceExtension : resolvedTheme === 'dark' ? 'dark' : 'light'}
            extensions={extensions}
            onChange={handleChange}
            onCreateEditor={handleEditorCreate}
            onUpdate={handleEditorUpdate}
            basicSetup={TEXT_EDITOR_BASIC_SETUP}
            readOnly={readOnlyPeer || draftRecovery !== null}
          />
        </div>
      )}

      <div className="viewer-footer">
        <div className="footer-title-group">
          <span className="title-badge" title={HIGHLIGHT_SOURCE_LABEL[textLanguage.source]}>
            {textLanguage.label}
          </span>
          <span className="title" title={fileName || '文本预览'}>
            {fileName || '文本预览'}
          </span>
          {isDirty ? <span className="dirty-dot" title="未保存的更改" /> : null}
        </div>

        <div className="footer-controls" aria-label="文档状态">
          <span
            className="status-item cursor-position"
            title={`第 ${cursorPosition.line} 行，第 ${cursorPosition.column} 列`}
          >
            {cursorPosition.line}:{cursorPosition.column}
          </span>
          <button
            type="button"
            className="status-item indent-toggle"
            aria-label={`缩进 ${indentSize}，切换为 ${indentSize === 4 ? 2 : 4} 空格`}
            title={`切换为 ${indentSize === 4 ? 2 : 4} 空格缩进`}
            disabled={!canUseEditorContent}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setIndentSize((previous) => previous === 4 ? 2 : 4)}
          >
            缩进 {indentSize}
          </button>
          <span className="status-item" title="换行符">
            {lineEnding}
          </span>
          <span className="status-item" title="文件编码">
            UTF-8
          </span>
          <span
            className="status-item"
            title={`当前字号 ${fontSize}px`}
            aria-label={`当前字号 ${fontSize}px`}
          >
            {fontSize}
          </span>
        </div>

        <div className="footer-actions">
          {isMarkdown ? <Button aria-label={markdownSourceMode ? '切换到 Markdown 预览' : '切换到 Markdown 源码'}
            className={`markdown-mode-toggle ${markdownSourceMode ? 'is-source' : 'is-rendered'}`}
            icon={markdownSourceMode ? <Code2 size={16} strokeWidth={1.25} /> : <Eye size={16} strokeWidth={1.25} />}
            size="small" theme="borderless" title={markdownSourceMode ? 'Markdown 预览' : 'Markdown 源码'}
            onClick={() => setMarkdownSourceMode(value => !value)} /> : null}
          <Button
            aria-label="保存"
            className="icon-action-btn"
            disabled={readOnlyPeer || !canUseEditorContent || draftRecovery !== null || !isDirty || isSaving}
            icon={<OutlineIcon name="save" variant="rounded" inheritColor />}
            loading={isSaving && !saveAsVisible}
            size="small"
            theme="borderless"
            title="保存"
            onClick={handleSave}
          />
          <Button
            aria-label="另存为"
            className="icon-action-btn"
            disabled={!canUseEditorContent || isSaving}
            icon={<OutlineIcon name="file-plus" variant="rounded" inheritColor />}
            size="small"
            theme="borderless"
            title="另存为"
            onClick={handleOpenSaveAs}
          />
          <Button
            aria-label="下载"
            className="icon-action-btn"
            disabled={!canUseEditorContent || isDownloading}
            icon={<OutlineIcon name="download" variant="rounded" inheritColor />}
            loading={isDownloading}
            size="small"
            theme="borderless"
            title="下载"
            onClick={() => void handleDownload()}
          />
        </div>
      </div>

      </TextViewerWrapper>

      <Modal
        cancelButtonProps={{ disabled: isSaving }}
        cancelText="取消"
        centered
        className="text-viewer-save-as-modal"
        closable={!isSaving}
        confirmLoading={isSaving}
        maskClosable={false}
        okButtonProps={{ disabled: !canUseEditorContent || !saveAsDraftName.trim() }}
        okText="保存副本"
        title="另存为"
        visible={saveAsVisible && active}
        width={380}
        onCancel={() => {
          if (!isSaving) setSaveAsVisible(false);
        }}
        onOk={() => void handleSaveAs()}
      >
        <TextViewerSaveAsContent htmlFor={saveAsInputId}>
          <span className="save-as-label">文件名称</span>
          <Input
            autoFocus
            disabled={isSaving}
            id={saveAsInputId}
            value={saveAsDraftName}
            onChange={setSaveAsDraftName}
            onEnterPress={() => void handleSaveAs()}
          />
        </TextViewerSaveAsContent>
      </Modal>
    </>
  );
};

export default TextViewer;
