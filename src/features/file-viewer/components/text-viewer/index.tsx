import { ActivityMarkButton } from '@/features/personal-activity';
import { activityScope } from '@/features/personal-activity/services/activity.api';
import { changedActivity } from '@/features/personal-activity/services/activity-store';
import { useReadingActivity } from '../../hooks/useReadingActivity';
import { editorAnchor, markdownAnchor, revealEditorLine, revealMarkdownLine, textViewportInset } from './text-activity';
import { editorLanguageExtension, updateEditorLanguage } from '@/components/code/editor-language';
import { getNumberFormatter } from '@/shared/i18n';
import { localizeApiError } from '@/service/request/localize-api-error';
import { useViewerTranslator } from '../useViewerTranslator';
import { CsvViewModes } from '../CsvViewModes';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useViewerZoomShortcuts } from '@/hooks/useViewerZoomShortcuts';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { editorAppearanceExtension } from '@/features/appearance/editor-theme';
import { useContext, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Modal, Toast } from '@douyinfe/semi-ui';
import CodeMirror from '@uiw/react-codemirror';
import { Code2, Eye } from 'lucide-react';
import OutlineIcon from '@/components/ui/outline-icon';
import { keymap, EditorView, type ViewUpdate } from '@codemirror/view';
import { EditorState, type Extension } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { useTheme } from '@/hooks/useTheme';
import { getFileLink } from '@/features/file-explorer/services/file.api';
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
import { resolveTextSaveFeedback, saveTextWithRevision, TextFileConflictError, TextFileSaveError, textSaveErrorMessage } from './text-viewer-save';
import { captureTextWriteOwner, createTextSaveAs } from './text-viewer-save-as';
import { notifyLibraryFileContentChanged } from '@/features/file-viewer/services/file-content-events';
import { API_CONFIG } from '@/config/api';
import { openTextEditLease, textEditLockName } from '@/features/file-viewer/services/text-edit-lease';
import { readLocalEditorText } from '../../services/local-preview';
import { useLocalTextEdit } from './use-local-text-edit';
import { readTextDocument } from '@/service/request/read-text-resource';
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
  localFileSize?: number;
  localEditable?: boolean;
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
const HIGHLIGHT_SOURCE_MESSAGE = {
  lezer: 'viewer.text.lezer',
  legacy: 'viewer.text.legacy',
  plain: 'viewer.text.plain',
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
  localFileSize,
  localEditable,
}) => {
  const local = localFileSize !== undefined;
  const localReadOnly = local && !localEditable;
  const { resolvedTheme } = useTheme();
  const { locale, t, translate } = useViewerTranslator();
  const editorLocaleRef = useRef(locale);
  const [initialEditorLanguage] = useState(() => editorLanguageExtension(locale));
  const formatNumber = getNumberFormatter(locale);
  const { window: inputWindow } = useWorkspaceViewerInput();
  const { updateFileTabResource, reloadActiveTab } = useFileViewer();
  const [content, setContent] = useState<string | null>(null);
  const [cursorPosition, setCursorPosition] = useState<CursorPosition>({ column: 1, line: 1 });
  const [draftRecovery, setDraftRecovery] = useState<DraftRecoveryState | null>(null);
  const [draftPreview, setDraftPreview] = useState(false);
  const [isDiscardingDraft, setIsDiscardingDraft] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [fontSize, setFontSize] = useState(DEFAULT_FONT_SIZE);
  const [indentSize, setIndentSize] = useState<TextIndentSize>(DEFAULT_TEXT_INDENT_SIZE);
  const [isDirty, setIsDirty] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedGeneration, setSavedGeneration] = useState(0);
  const readingGeneration = `${reloadToken}:${savedGeneration}`;
  const [lineEnding, setLineEnding] = useState<'CRLF' | 'CR' | 'LF'>('LF');
  const [saveAsDraftName, setSaveAsDraftName] = useState('');
  const [saveAs, setSaveAs] = useState<ReturnType<typeof createTextSaveAs> | null>(null);
  const writeContext = useRef<() => boolean>(() => false);
  const saveAsInputId = useId();
  const saveInFlightRef = useRef(false);
  const saveValidationRef = useRef<AbortController | null>(null);
  // A successful save can replace the object behind a still-valid signed URL.
  const savedLinkPendingRef = useRef(false);
  const downloadInFlightRef = useRef(false);
  const [wordWrap, setWordWrap] = useState(false);
  const [markdownSourceMode, setMarkdownSourceMode] = useState(false);
  const markdownViewport = useRef<HTMLDivElement>(null);
  const markdownPosition = useRef({ source: false, top: 0, left: 0 });
  const previewRestorePending = useRef(false);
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
  useLayoutEffect(() => {
    editorLocaleRef.current = locale;
    const editor = editorViewRef.current;
    if (editor?.dom.isConnected) updateEditorLanguage(editor, locale);
  }, [locale]);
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
  const canUseEditorContent = active && content !== null && !isLoading && !loadFailed;
  useLayoutEffect(() => { setSaveAs(null); }, [active, resourceIdentity]);
  // Same-library tab changes keep an already submitted copy's original snapshot.
  useLayoutEffect(() => {
    let live = true;
    const backend = API_CONFIG.BASE_URL;
    writeContext.current = () => live && backend === API_CONFIG.BASE_URL;
    return () => { live = false; };
  }, [accountScope, libraryId]);
  const isMarkdown = !local && /\.(md|markdown)$/iu.test(String(fileName || ''));
  useEffect(() => {
    markdownPosition.current = { source: false, top: 0, left: 0 };
    previewRestorePending.current = false;
    setMarkdownSourceMode(false);
  }, [resourceIdentity, fileName]);

  const restoreMarkdownPosition = useCallback(() => {
    const viewport = markdownViewport.current;
    if (!viewport || !previewRestorePending.current || !viewport.clientHeight) return;
    const { top, left } = markdownPosition.current;
    viewport.scrollTop = top;
    viewport.scrollLeft = left;
    previewRestorePending.current = false;
  }, []);
  useLayoutEffect(() => {
    if (active && !isLoading && !markdownSourceMode) restoreMarkdownPosition();
  }, [active, isLoading, markdownSourceMode, restoreMarkdownPosition]);

  const syncRetentionPin = useCallback(() => {
    const nextPinned = isDirtyRef.current || !draftPersistedRef.current;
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

  const { original: localOriginal, save: saveLocal, writing: localWriting, dialog: localDialog, error: localError } = useLocalTextEdit({
    tabId, url, fileName, active, editable: local && !!localEditable, changed: isDirty,
    content: contentRef, baseline: baseEditorContentRef, dirty: isDirtyRef, revision: editGenerationRef,
    setDirty: setDirtyState, reset: setEditorContent,
  });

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
      Toast.error(translate('viewer.text.draftPersistFailed'));
    }
  }, [setDraftPersistedState, translate]);

  const flushDraft = useCallback(async () => {
    clearDraftTimer();
    if (local) return true;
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
  }, [clearDraftTimer, local, reportDraftFailure, setDraftPersistedState]);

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
      busy: () => Toast.info(translate('viewer.text.peerBusy')),
    });
    requestEdit.current = handle.request;
    return () => { mounted = false; handle.close(); };
  }, [leaseName, flushDraft, translate]);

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
    if (view?.dom.isConnected) {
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
    if (isMarkdown) {
      const viewport = markdownViewport.current;
      if (viewport?.clientHeight && !previewRestorePending.current) {
        markdownPosition.current = { source: false, top: viewport.scrollTop, left: viewport.scrollLeft };
      }
      nextSnapshot.markdown = { ...markdownPosition.current };
    }
    latestSessionSnapshotRef.current = nextSnapshot;
    return nextSnapshot;
  }, [isMarkdown]);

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
    if (isMarkdown && normalized.markdown) {
      markdownPosition.current = { ...normalized.markdown };
      previewRestorePending.current = true;
      setMarkdownSourceMode(normalized.markdown.source);
      if (!normalized.markdown.source) restoreMarkdownPosition();
    }
    applySessionSnapshotToEditor(normalized);
  }, [applySessionSnapshotToEditor, isMarkdown, restoreMarkdownPosition]);

  const sessionAdapter = useMemo<ViewerSessionAdapter<TextViewerSessionSnapshot>>(() => ({
    transferBlockReason: () => isDirtyRef.current || saveInFlightRef.current || draftRecoveryRef.current || draftHydratingRef.current
      ? translate('viewer.text.moveBlocked') : null,
    capture: captureTextSessionSnapshot,
    restore: restoreTextSessionSnapshot,
    suspend: () => undefined,
    resume: () => undefined,
    estimateSnapshotBytes: () => TEXT_VIEWER_SESSION_ESTIMATED_BYTES,
    estimateHotCostUnits: () => {
      const length = contentRef.current.length;
      if (isMarkdown && !markdownPosition.current.source && length >= 128 * 1024) return 8;
      return length >= 2 * 1024 * 1024 ? 8 : length >= 512 * 1024 ? 4 : 2;
    },
    getPinReasons: () => {
      if (isDirtyRef.current || !draftPersistedRef.current || draftRecoveryRef.current) return ['dirty'];
      if (draftHydratingRef.current || saveInFlightRef.current || savedLinkPendingRef.current || discardInFlightRef.current
        || downloadInFlightRef.current) return ['busy'];
      return [];
    },
  }), [captureTextSessionSnapshot, isMarkdown, restoreTextSessionSnapshot, translate]);

  const {
    capture: captureSessionSnapshot,
    notifyRetentionChanged,
    waitForInitialRestore,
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
  useEffect(() => {
    notifyRetentionChanged();
  }, [isLoading, isSaving, isDownloading, isDiscardingDraft, draftRecovery, markdownSourceMode, notifyRetentionChanged]);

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
    view.scrollDOM.dataset.workspaceScroll = '';
    updateEditorLanguage(view, editorLocaleRef.current);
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
    const controller = new AbortController();
    setIsLoading(true);
    setLoadFailed(false);

    (async () => {
      try {
        // Preserve the latest in-memory draft before an external reload replaces the buffer.
        if (bufferIdentityRef.current && !(await flushDraft())) {
          if (!cancelled) Toast.warning(translate('viewer.text.draftPreserved'));
          return;
        }
        if (cancelled) return;
        draftHydratingRef.current = true;
        if (localFileSize !== undefined) {
          const text = await readLocalEditorText(url, localFileSize, controller.signal);
          if (!cancelled) {
            loadedUrlRef.current = loadKey;
            localOriginal.current = text;
            baseEditorContentRef.current = normalizeEditorContent(text);
            setEditorContent(baseEditorContentRef.current, false);
            setLineEnding(resolveLineEnding(text));
          }
          return;
        }
        const { content: remoteContent, revision: contentHashRevision } = await readTextDocument(url, controller.signal);
        if (!contentHashRevision) runtimeLogger.warn('Text content revision is unavailable');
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
        savedLinkPendingRef.current = false;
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
          if (!cancelled) Toast.error(translate('viewer.text.draftRecoveryFailed'));
        }
      } catch (error: any) {
        if (!cancelled) {
          runtimeLogger.error('文本文件加载失败:', error);
          setLoadFailed(true);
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
      controller.abort();
    };
  }, [
    contentRevision,
    leasePending,
    readOnlyPeer,
    localFileSize,
    localOriginal,
    flushDraft,
    reloadToken,
    resourceIdentity,
    setDraftPersistedState,
    setEditorContent,
    updateDraftRecovery,
    translate,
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

  // A background tab still owns its pending save. Only disposal or a new
  // source invalidates the read that checks the remote revision.
  useLayoutEffect(() => () => {
    saveValidationRef.current?.abort();
  }, [resourceIdentity, url, reloadToken, contentRevision]);

  const handleSave = useCallback(async () => {
    if (local) {
      if (canUseEditorContent) await saveLocal();
      return;
    }
    if ((leaseName && writerRef.current !== leaseName) || !nodeId || !canUseEditorContent || !isDirtyRef.current || draftRecoveryRef.current || isSaving || saveInFlightRef.current) return;
    saveInFlightRef.current = true;
    setIsSaving(true);
    clearDraftTimer();
    const savedContent = contentRef.current;
    const savedEditorContent = normalizeEditorContent(savedContent);
    const saveIdentity = resourceIdentityRef.current;
    const saveLoadGeneration = bufferLoadGenerationRef.current;
    const validation = new AbortController();
    saveValidationRef.current = validation;
    const owner = captureTextWriteOwner(accountScope, writeContext.current);
    const isCurrent = () => owner() && !validation.signal.aborted && saveIdentity !== null
      && resourceIdentityRef.current === saveIdentity && bufferIdentityRef.current === saveIdentity
      && bufferLoadGenerationRef.current === saveLoadGeneration;
    try {
      let savedRevision: string | null = null;
      try {
        savedRevision = await createTextContentRevision(savedContent);
      } catch (error) {
        runtimeLogger.warn('创建已保存文本 revision 失败:', error);
      }
      const { detail, savedNode } = await saveTextWithRevision({
        nodeId, libraryId: Number(libraryId), content: savedContent, baseRevision: baseContentRevisionRef.current,
        validationSignal: validation.signal,
        assertCurrent: () => {
          if (!isCurrent()) throw new TextFileSaveError('context-changed');
        },
      });
      const savedNodeId = savedNode.id;
      // A confirmed overwrite changes the source even if refreshing its signed link fails.
      const scope = owner() && activityScope(detail.libraryId);
      if (scope) changedActivity(scope, savedNodeId);
      if (!isCurrent()) {
        if (owner()) refreshDirectoryInTree(detail.parentId);
        return;
      }
      const identity = saveIdentity;
      setSavedGeneration(previous => previous + 1);
      savedLinkPendingRef.current = true;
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
        if (!isCurrent()) {
          if (owner()) refreshDirectoryInTree(detail.parentId);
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
      if (!isCurrent()) {
        if (owner()) refreshDirectoryInTree(detail.parentId);
        return;
      }
      refreshDirectoryInTree(detail.parentId);
      const feedback = resolveTextSaveFeedback({
        draftCleanupFailed,
        editedDuringSave,
        followUpDraftPersisted,
      });
      if (feedback.level === 'warning') {
        Toast.warning(translate(feedback.messageKey));
      } else {
        Toast.success(translate(feedback.messageKey));
      }
      try {
        const newUrl = (await getFileLink(savedNodeId, detail.libraryId))?.trim();
        if (newUrl && isCurrent()) {
          loadedUrlRef.current = `${newUrl}::${reloadToken}::${savedRevision ?? ''}`;
          updateFileTabResource(tabId, {
            contentRevision: savedRevision,
            expectedNodeId: savedNodeId,
            fileUrl: newUrl,
          });
          savedLinkPendingRef.current = false;
        }
      } catch {
        // Keep the buffer mounted until another save or reload supplies a usable link.
      }
    } catch (error: any) {
      if (validation.signal.aborted && error === validation.signal.reason) return;
      runtimeLogger.error('文本保存失败:', error);
      if (isCurrent()) {
        Toast.error(error instanceof TextFileSaveError
          ? translate(textSaveErrorMessage[error.reason])
          : localizeApiError(error, translate, translate('viewer.text.saveFailed')));
        scheduleDraftFlush();
        if (error instanceof TextFileConflictError && accountScope && libraryId) {
          notifyLibraryFileContentChanged({ accountScope, backendScope: API_CONFIG.BASE_URL, libraryId, nodeId });
        }
      }
    } finally {
      saveValidationRef.current = null;
      saveInFlightRef.current = false;
      if (isAliveRef.current) setIsSaving(false);
    }
  }, [
    canUseEditorContent,
    local,
    saveLocal,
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
    translate,
    updateFileTabResource,
  ]);

  const handleOpenSaveAs = useCallback(() => {
    if (local) {
      if (canUseEditorContent && localEditable !== undefined) void saveLocal(true);
      return;
    }
    if (!nodeId || !libraryId || !canUseEditorContent || isSaving || saveAs
      || !resourceIdentity || bufferIdentityRef.current !== resourceIdentity) return;
    setSaveAsDraftName(String(fileName || '').trim() || translate('viewer.text.untitled'));
    setSaveAs(createTextSaveAs(nodeId, libraryId, captureTextWriteOwner(accountScope, writeContext.current)));
  }, [accountScope, canUseEditorContent, fileName, isSaving, libraryId, nodeId, resourceIdentity, saveAs, translate, local, localEditable, saveLocal]);

  const handleSaveAs = useCallback(async () => {
    if (!saveAs || !canUseEditorContent || isSaving || saveInFlightRef.current
      || resourceIdentityRef.current !== resourceIdentity || bufferIdentityRef.current !== resourceIdentity) return;
    const normalizedName = saveAsDraftName.trim();
    const validation = validateWindowsLikeFileName(normalizedName);
    if (!validation.valid) {
      Toast.warning(translate('viewer.text.fileNameRequired'));
      return;
    }
    saveInFlightRef.current = true;
    setIsSaving(true);
    try {
      await saveAs.submit(normalizedName, contentRef.current, parentId => {
        Toast.success(translate('viewer.text.savedCopy'));
        refreshDirectoryInTree(parentId);
        setSaveAs(current => current === saveAs ? null : current);
      });
    } catch (error) {
      if (!saveAs.current()) return;
      runtimeLogger.error('另存为失败:', error instanceof Error ? error.name : 'unknown');
      Toast.error(localizeApiError(error, translate, translate('viewer.text.saveCopyFailed')));
    } finally {
      saveInFlightRef.current = false;
      if (isAliveRef.current) setIsSaving(false);
    }
  }, [canUseEditorContent, isSaving, resourceIdentity, saveAs, saveAsDraftName, translate]);

  const handleDownload = useCallback(async () => {
    if (!canUseEditorContent || isDownloading || downloadInFlightRef.current) return;
    downloadInFlightRef.current = true;
    setIsDownloading(true);
    try {
      const savedPath = await saveTextContentToDesktop(
        window.electronAPI,
        fileName ?? '',
        contentRef.current,
        locale,
      );
      if (savedPath) Toast.success(translate('viewer.text.downloaded'));
    } catch (error: any) {
      runtimeLogger.error('文本下载失败:', error);
      Toast.error(localizeApiError(error, translate, translate('viewer.text.downloadFailed')));
    } finally {
      downloadInFlightRef.current = false;
      if (isAliveRef.current) setIsDownloading(false);
    }
  }, [canUseEditorContent, fileName, isDownloading, locale, translate]);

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
      if (isAliveRef.current && resourceIdentityRef.current === identity) Toast.error(translate('viewer.text.discardDraftFailed'));
    } finally {
      discardInFlightRef.current = false;
      if (isAliveRef.current) setIsDiscardingDraft(false);
    }
  }, [leaseName, draftRecovery, resourceIdentity, setDraftPersistedState, setEditorContent, updateDraftRecovery, translate]);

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
    const nextExtensions: Extension[] = [saveKeymap, fontTheme, wrapExtension, indentExtension, initialEditorLanguage];
    // CodeMirror reveals selections itself. Exclude the portion above the editor's visible top.
    nextExtensions.push(EditorView.scrollMargins.of(view => ({ top: textViewportInset(view.scrollDOM) })));
    if (textLanguage.extension) nextExtensions.push(textLanguage.extension);
    return nextExtensions;
  }, [fontTheme, indentExtension, initialEditorLanguage, saveKeymap, textLanguage, wrapExtension]);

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
    if (!local) setLineEnding('LF');
    setContent(value);
    editGenerationRef.current += 1;
    setDirtyState(value !== baseEditorContentRef.current);
    if (local) return;
    setDraftPersistedState(false);
    scheduleDraftFlush();
  }, [leaseName, local, scheduleDraftFlush, setDirtyState, setDraftPersistedState]);

  const preview = isMarkdown && !markdownSourceMode;
  // A local draft has no corresponding server version. Its text must stay on this device.
  const canRecord = canUseEditorContent && !local && !isDirty && !isSaving && !draftRecovery && !!content;
  const readAnchor = (manual = false) => {
    if (preview) return markdownViewport.current ? markdownAnchor(markdownViewport.current, manual) : undefined;
    const view = editorViewRef.current;
    return view?.dom.isConnected ? editorAnchor(view, manual) : undefined;
  };
  const reading = useReadingActivity({
    accountScope, libraryId, workId: nodeId, itemId: nodeId, active: canRecord, ready: canRecord, waitForInitialRestore,
    generation: readingGeneration, pageKey: preview ? 'markdown' : 'editor',
    viewport: () => preview ? markdownViewport.current : editorViewRef.current?.scrollDOM,
    read: readAnchor,
    locate: (id, anchor, fromMark) => {
      if (id !== nodeId || anchor.kind !== 'text' || !anchor.line) return 'invalid';
      if (preview) {
        const stage = markdownViewport.current;
        if (!stage) return 'pending';
        if (!fromMark && readAnchor()?.line === anchor.line) return 'located';
        return revealMarkdownLine(stage, anchor.line) ? 'located' : 'invalid';
      }
      const view = editorViewRef.current;
      if (!view?.dom.isConnected) return 'pending';
      if (restoreFrameRef.current != null) {
        cancelAnimationFrame(restoreFrameRef.current);
        restoreFrameRef.current = null;
      }
      return revealEditorLine(view, anchor, fromMark) ? 'located' : 'invalid';
    },
  });

  if (!active && content === null) return null;

  return (
    <>
      <TextViewerSaveAsModalStyle />
      {localDialog}
      <TextViewerWrapper data-text-viewer data-scroll-under-tabs="viewer" aria-busy={isLoading || undefined}>
      {active && localError && isDirty && (
        <section className="draft-recovery-bar" role="alert">
          <span className="draft-recovery-copy">{localError}</span>
          <div className="draft-recovery-actions">
            <Button theme="borderless" disabled={localWriting} onClick={() => reloadActiveTab(tabId)}>{t('viewer.text.reloadDisk')}</Button>
            <Button theme="borderless" disabled={localWriting} onClick={handleOpenSaveAs}>{t('viewer.action.saveCopy')}</Button>
          </div>
        </section>
      )}
      {active && readOnlyPeer && !leasePending && !loadFailed && (
        <section className="draft-recovery-bar" aria-label={t('viewer.text.peerTitle')}>
          <span role="status">{t('viewer.text.peerReadOnly')}</span>
          <Button size="small" theme="borderless" onClick={() => requestEdit.current()}>{t('viewer.text.takeOver')}</Button>
        </section>
      )}
      {active && !readOnlyPeer && draftRecovery && !isLoading && !loadFailed ? (
        <section className="draft-recovery-bar" aria-label={t('viewer.text.draftTitle')}>
          <div className="draft-recovery-copy" role="status">
            <strong>{draftRecovery.conflict ? t('viewer.text.draftConflict') : t('viewer.text.draftAvailable')}</strong>
            <span>
              {t(draftPreview ? 'viewer.text.draftPreview' : 'viewer.text.latestPreview')}
              {draftRecovery.conflict ? t('viewer.text.draftRestoreSaveRequired') : t('viewer.text.draftRestorePrompt')}
            </span>
          </div>
          <div className="draft-recovery-actions">
            <Button size="small" theme="borderless" disabled={isDiscardingDraft} onClick={handlePreviewDraft}>
              {draftPreview ? t('viewer.text.showLatest') : t('viewer.text.showDraft')}
            </Button>
            <Button size="small" theme="borderless" disabled={isDiscardingDraft} onClick={handleRestoreDraft}>
              {t('viewer.text.restoreDraft')}
            </Button>
            <Button size="small" theme="borderless" loading={isDiscardingDraft} disabled={isDiscardingDraft}
              onClick={() => void handleDiscardDraft()}>
              {t('viewer.text.useLatest')}
            </Button>
          </div>
        </section>
      ) : null}
      {isLoading ? (
        <div className="editor-stage" aria-busy="true" />
      ) : loadFailed ? (
        <div className="state-error" role="alert">{t('viewer.text.loadFailed')}</div>
      ) : isMarkdown && !markdownSourceMode ? (
        <div className="markdown-stage" data-workspace-scroll="blocks" ref={markdownViewport} tabIndex={0}
          onScroll={scheduleSessionCapture}>
          <MarkdownDocument>{content ?? ''}</MarkdownDocument>
        </div>
      ) : (
        <div className="editor-stage" data-local-text-editor={local || undefined}>
          <CodeMirror
            value={content ?? ''}
            height="100%"
            theme={appearance ? appearanceExtension : resolvedTheme === 'dark' ? 'dark' : 'light'}
            extensions={extensions}
            onChange={localReadOnly ? undefined : handleChange}
            onCreateEditor={handleEditorCreate}
            onUpdate={handleEditorUpdate}
            basicSetup={TEXT_EDITOR_BASIC_SETUP}
            readOnly={localReadOnly || readOnlyPeer || draftRecovery !== null}
          />
        </div>
      )}

      <div className="viewer-footer">
        <CsvViewModes blocked={!local && (isDirty || isSaving || isDiscardingDraft || !!draftRecovery || savedLinkPendingRef.current)} />
        <div className="footer-title-group">
          <span className="title-badge" title={t(HIGHLIGHT_SOURCE_MESSAGE[textLanguage.source])}>
            {textLanguage.defaultLabel === 'log' ? t('viewer.text.log')
              : textLanguage.defaultLabel === 'text' ? t('viewer.text.plain') : textLanguage.label}
          </span>
          <span className="title" title={fileName || t('viewer.text.title')}>
            {fileName || t('viewer.text.title')}
          </span>
          {isDirty ? <span className="dirty-dot" title={t('viewer.text.dirty')} /> : null}
        </div>

        <div className="footer-controls" aria-label={t('viewer.text.status')}>
          <span
            className="status-item cursor-position"
            title={t('viewer.text.position', { line: cursorPosition.line, column: cursorPosition.column })}
          >
            {formatNumber.format(cursorPosition.line)}:{formatNumber.format(cursorPosition.column)}
          </span>
          <button
            type="button"
            className="status-item indent-toggle"
            aria-label={t('viewer.text.indentToggle', { current: indentSize, next: indentSize === 4 ? 2 : 4 })}
            title={t('viewer.text.indentNext', { count: indentSize === 4 ? 2 : 4 })}
            disabled={!canUseEditorContent}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setIndentSize((previous) => previous === 4 ? 2 : 4)}
          >
            {t('viewer.text.indentSize', { count: indentSize })}
          </button>
          <span className="status-item" title={t('viewer.text.lineEnding')}>
            {lineEnding}
          </span>
          <span className="status-item" title={t('viewer.text.encoding')}>
            UTF-8
          </span>
          <span
            className="status-item"
            title={t('viewer.text.fontSize', { size: fontSize })}
            aria-label={t('viewer.text.fontSize', { size: fontSize })}
          >
            {formatNumber.format(fontSize)}
          </span>
        </div>

        {localReadOnly && <span className="status-item">{t('viewer.text.localReadOnly')}</span>}
        <div className="footer-actions">
          {canRecord && reading.target && (
            <ActivityMarkButton key={readingGeneration} className="icon-action-btn" mode="text" target={reading.target}
              anchor={() => readAnchor(true)} />
          )}
          {isMarkdown ? <Button aria-label={markdownSourceMode ? t('viewer.text.switchMarkdownPreview') : t('viewer.text.switchMarkdownSource')}
            className={`markdown-mode-toggle ${markdownSourceMode ? 'is-source' : 'is-rendered'}`}
            icon={markdownSourceMode ? <Code2 size={16} strokeWidth={1.25} /> : <Eye size={16} strokeWidth={1.25} />}
            size="small" theme="borderless" title={markdownSourceMode ? t('viewer.text.markdownPreview') : t('viewer.text.markdownSource')}
            onClick={() => {
              pendingSessionSnapshotRef.current = captureTextSessionSnapshot();
              markdownPosition.current.source = !markdownSourceMode;
              previewRestorePending.current = markdownSourceMode;
              if (markdownSourceMode) editorViewRef.current = null;
              setMarkdownSourceMode(!markdownSourceMode);
            }} /> : null}
          {!localReadOnly && <Button
            aria-label={t('viewer.action.save')}
            className="icon-action-btn"
            disabled={readOnlyPeer || !canUseEditorContent || draftRecovery !== null || !isDirty || isSaving || localWriting}
            icon={<OutlineIcon name="save" variant="rounded" inheritColor />}
            loading={(isSaving && !saveAs) || localWriting}
            size="small"
            theme="borderless"
            title={t('viewer.action.save')}
            onClick={handleSave}
          />}
          {(!local || localEditable !== undefined) && <Button
            aria-label={t(local ? 'viewer.action.saveCopy' : 'viewer.action.saveAs')}
            className="icon-action-btn"
            disabled={!canUseEditorContent || isSaving || localWriting}
            icon={<OutlineIcon name="file-plus" variant="rounded" inheritColor />}
            size="small"
            theme="borderless"
            title={t(local ? 'viewer.action.saveCopy' : 'viewer.action.saveAs')}
            onClick={handleOpenSaveAs}
          />}
          {!local && <Button
            aria-label={t('viewer.action.download')}
            className="icon-action-btn"
            disabled={!canUseEditorContent || isDownloading}
            icon={<OutlineIcon name="download" variant="rounded" inheritColor />}
            loading={isDownloading}
            size="small"
            theme="borderless"
            title={t('viewer.action.download')}
            onClick={() => void handleDownload()}
          />}
        </div>
      </div>

      </TextViewerWrapper>

      <Modal
        cancelButtonProps={{ disabled: isSaving }}
        cancelText={t('common.cancel')}
        centered
        className="text-viewer-save-as-modal"
        closable={!isSaving}
        confirmLoading={isSaving}
        maskClosable={false}
        okButtonProps={{ disabled: !canUseEditorContent || !saveAsDraftName.trim() }}
        okText={t('viewer.action.saveCopy')}
        title={t('viewer.action.saveAs')}
        visible={!!saveAs && active}
        width={380}
        onCancel={() => {
          if (!isSaving) setSaveAs(null);
        }}
        onOk={() => void handleSaveAs()}
      >
        <TextViewerSaveAsContent htmlFor={saveAsInputId}>
          <span className="save-as-label">{t('viewer.text.fileName')}</span>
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
