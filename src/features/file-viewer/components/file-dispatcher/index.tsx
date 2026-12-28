import { useI18n } from '@/shared/i18n/react';
import type { MessageKey } from '@/shared/i18n';
import type { FileViewerFileType } from '@/shared/file-viewer-types';
import { PluginViewer } from '../plugin-viewer';
import { installManagedViewerContributions } from '../../contributions/installed-viewers';
import { isCsvFile, isCsvFileName, viewerRegistry, resolveViewerContribution } from '../../contributions/viewer-registry';
import { builtInViewerId, isBuiltInViewerId, resourceViewerId } from '@/shared/viewer-contribution-id';
import { ViewerContributionContext } from '../../session/viewer-contribution.context';
import React from 'react';
import type { LocalFilePreviewSource } from '@/shared/local-file-preview';
import { LOCAL_PREVIEW_PREFIX, LOCAL_TEXT_EDITOR_BYTES } from '../../services/local-preview';
import { afterLocalEdits } from '../../services/local-text-edits';
import { MAX_WORKBOOK_BYTES } from '../../services/read-spreadsheet';
import { detachLocalPreview, openLocalPreview } from '../../services/local-preview-media';
import { LocalTextPages } from './LocalTextPages';
import { LocalAudioPreview } from './LocalAudioPreview';
import { lazyWorkspaceView } from '@/features/library-workspace/lazy-workspace-view';
import styled from 'styled-components';
import FloatingViewerDock from '@/components/ui/floating-viewer-dock';
import ViewerOptionsButton from '../ViewerOptionsButton';
import ViewerOptionsDialog from '../ViewerOptionsDialog';
import { CsvViewModeContext, ViewerOptionsContext } from '../viewer-options.context';
import { CsvViewModes } from '../CsvViewModes';
import type { FileDispatcherProps } from '../../contributions/viewer.types';

// Register the dispatcher eagerly, but load only the selected viewer inside its pane.
const ImageViewer = lazyWorkspaceView(() => import('../image-viewer'));
const VideoViewer = lazyWorkspaceView(() => import('../video-viewer'));
const ComicViewer = lazyWorkspaceView(() => import('../comic-viewer'));
const GalleryViewer = lazyWorkspaceView(() => import('../gallery-viewer'));
const AsmrViewer = lazyWorkspaceView(() => import('../asmr-viewer'));
const AsmrArchiveViewer = lazyWorkspaceView(() => import('../../../archive-viewer/components/asmr-archive-viewer'));
const ComicArchiveViewer = lazyWorkspaceView(() => import('../../../archive-viewer/components/comic-archive-viewer'));
const GalleryArchiveViewer = lazyWorkspaceView(() => import('../../../archive-viewer/components/gallery-archive-viewer'));
const VideoArchiveViewer = lazyWorkspaceView(() => import('../../../archive-viewer/components/video-archive-viewer'));
const UnifiedAudioViewer = lazyWorkspaceView(() => import('../../../audio-viewer/components/unified-audio-viewer'));
const PdfViewer = lazyWorkspaceView(() => import('../pdf-viewer'));
const SpreadsheetViewer = lazyWorkspaceView(() => import('../spreadsheet-viewer'));
// Keep the editor surface and header fade in place before the lazy editor mounts.
const textSurface = { 'data-text-viewer': true, 'data-scroll-under-tabs': 'viewer' };
const TextViewer = lazyWorkspaceView(() => import('../text-viewer'), textSurface);

const DispatcherWrapper = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  min-height: 0;

  /* Preserve the viewer's size and origin. Only its reading surface may paint into this padding. */
  &:has(> [data-scroll-under-tabs='viewer']) {
    box-sizing: border-box;
    padding-top: var(--file-tabs-overlap, 0px);
    overflow: clip;
  }

  &:has(> [data-text-viewer]) {
    background: var(--workspace-canvas, var(--app-editor-bg, var(--app-bg)));
  }

  .comic-plugin-content { display: flex; flex: 1; min-height: 0; width: calc(100% - 64px); }
  > [data-csv-modes] { border-top: 1px solid var(--app-border); padding: 3px 12px; }

  .viewer-selector { padding: 4px 8px; display: flex; gap: 8px; align-items: center; font-size: 12px; }
  .viewer-selector button, .viewer-selector select { min-height: 28px; border: 1px solid var(--app-border-strong); border-radius: var(--app-radius-small); color: var(--app-text); background: var(--app-panel); padding: 2px 8px; }
  .viewer-selector button:focus-visible, .viewer-selector select:focus-visible { outline: 2px solid var(--app-focus-border); outline-offset: 2px; }
  .unsupported-container {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    padding: 40px;
    text-align: center;
    
    .filename {
      user-select: none;
      color: var(--semi-color-text-2);
      font-size: 14px;
    }

    .download-btn {
      padding: 10px 24px;
      background: var(--semi-color-primary);
      color: var(--app-accent-foreground);
      text-decoration: none;
      border-radius: 6px;
      transition: background 0.2s;
      &:hover {
        background: var(--semi-color-primary-hover);
      }
    }
  }

`;

/**
 * 文件分发器组件
 * 根据文件类型渲染对应的查看器 Feature
 */
const BuiltInDispatcher: React.FC<FileDispatcherProps> = ({
  accountScope,
  libraryId,
  nodeId,
  fileUrl,
  fileName,
  fileType,
  returnTarget,
  videoMediaNodeId,
  videoCoverNodeId,
  videoSubtitleSources,
  videoPlaylist,
  videoAutoPlay = false,
  videoTransition,
  active = true,
  reloadToken = 0,
  contentRevision,
  tabId,
}) => {
  const { t } = useI18n();
  if (!fileUrl) return null;

  switch (fileType) {
    case 'image':
      return (
        <ImageViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          libraryId={libraryId}
          nodeId={nodeId}
          reloadToken={reloadToken}
          tabId={tabId}
          url={fileUrl}
        />
      );
    
    case 'audio':
      return (
        <UnifiedAudioViewer
          accountScope={accountScope}
          contentRevision={contentRevision}
          folderNodeId={nodeId}
          fileUrl={fileUrl}
          fileName={fileName}
          libraryId={libraryId}
          active={active}
          tabId={tabId}
          reloadToken={reloadToken}
        />
      );

    case 'video':
      return (
        <VideoViewer
          accountScope={accountScope}
          contentRevision={contentRevision}
          libraryId={libraryId}
          nodeId={nodeId}
          url={fileUrl}
          fileName={fileName}
          active={active}
          tabId={tabId}
          returnTarget={returnTarget}
          mediaNodeId={videoMediaNodeId}
          coverNodeId={videoCoverNodeId}
          subtitleSources={videoSubtitleSources}
          playlist={videoPlaylist}
          autoPlay={videoAutoPlay}
          transition={videoTransition}
          reloadToken={reloadToken}
        />
      );

    case 'spreadsheet':
      return <SpreadsheetViewer {...{ accountScope, active, contentRevision, libraryId, nodeId, tabId, reloadToken }}
        format={isCsvFileName(fileName) ? 'csv' : 'xlsx'} url={fileUrl} />;

    case 'pdf':
      return (
        <PdfViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          libraryId={libraryId}
          nodeId={nodeId}
          reloadToken={reloadToken}
          tabId={tabId}
          url={fileUrl}
        />
      );

    case 'text':
      return (
        <TextViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          libraryId={libraryId}
          nodeId={nodeId}
          reloadToken={reloadToken}
          tabId={tabId}
          url={fileUrl}
        />
      );

    case 'comic':
      return (
        <ComicViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          fileUrl={fileUrl}
          folderNodeId={nodeId}
          libraryId={libraryId}
          reloadToken={reloadToken}
          tabId={tabId}
        />
      );

    case 'gallery':
      return (
        <GalleryViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          folderNodeId={nodeId}
          libraryId={libraryId}
          reloadToken={reloadToken}
          tabId={tabId}
        />
      );

    case 'asmr':
      return (
        <AsmrViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          fileUrl={fileUrl}
          folderNodeId={nodeId}
          libraryId={libraryId}
          reloadToken={reloadToken}
          tabId={tabId}
        />
      );

    case 'asmr_archive':
      return (
        <AsmrArchiveViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          fileUrl={fileUrl}
          folderNodeId={nodeId}
          libraryId={libraryId}
          reloadToken={reloadToken}
          tabId={tabId}
        />
      );

    case 'comic_archive':
      return (
        <ComicArchiveViewer
          accountScope={accountScope}
          contentRevision={contentRevision}
          folderNodeId={nodeId}
          fileUrl={fileUrl}
          fileName={fileName}
          libraryId={libraryId}
          active={active}
          reloadToken={reloadToken}
          returnTarget={returnTarget}
          tabId={tabId}
        />
      );

    case 'gallery_archive':
      return (
        <GalleryArchiveViewer
          accountScope={accountScope}
          contentRevision={contentRevision}
          folderNodeId={nodeId}
          fileUrl={fileUrl}
          fileName={fileName}
          libraryId={libraryId}
          active={active}
          reloadToken={reloadToken}
          returnTarget={returnTarget}
          tabId={tabId}
        />
      );

    case 'video_archive':
      return (
        <VideoArchiveViewer
          accountScope={accountScope}
          active={active}
          contentRevision={contentRevision}
          fileName={fileName}
          fileUrl={fileUrl}
          folderNodeId={nodeId}
          libraryId={libraryId}
          reloadToken={reloadToken}
          tabId={tabId}
        />
      );

    case 'audio_archive':
      return (
        <UnifiedAudioViewer
          accountScope={accountScope}
          contentRevision={contentRevision}
          folderNodeId={nodeId}
          fileUrl={fileUrl}
          fileName={fileName}
          libraryId={libraryId}
          active={active}
          tabId={tabId}
          reloadToken={reloadToken}
        />
      );

    default:
      return (
        <DispatcherWrapper>
          <div className="unsupported-container">
            <p>{t('viewer.dispatcher.unsupported')}</p>
            <p className="filename">{fileName}</p>
            <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="download-btn">
              {t('viewer.action.download')}
            </a>
          </div>
        </DispatcherWrapper>
      );
  }
};

const disposeCsv = installManagedViewerContributions(PluginViewer);
if (import.meta.hot) import.meta.hot.dispose(disposeCsv);
const disposeBuiltIns = viewerRegistry.installBuiltIns(BuiltInDispatcher);
if (import.meta.hot) import.meta.hot.dispose(disposeBuiltIns);

class ViewerBoundary extends React.Component<React.PropsWithChildren<{ onError?: () => void; fallback: React.ReactNode }>, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onError?.(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}
const viewerKindMessage = {
  image: 'viewer.kind.image',
  video: 'viewer.kind.video',
  audio: 'viewer.kind.audio',
  pdf: 'viewer.kind.pdf',
  spreadsheet: 'viewer.kind.spreadsheet',
  text: 'viewer.kind.text',
  comic: 'viewer.kind.comic',
  gallery: 'viewer.kind.gallery',
  asmr: 'viewer.kind.asmr',
  asmr_archive: 'viewer.kind.asmrArchive',
  comic_archive: 'viewer.kind.comicArchive',
  video_archive: 'viewer.kind.videoArchive',
  audio_archive: 'viewer.kind.audioArchive',
  gallery_archive: 'viewer.kind.galleryArchive',
  other: 'viewer.kind.other',
} satisfies Record<FileViewerFileType, MessageKey>;

const FileDispatcher: React.FC<FileDispatcherProps> = props => {
  const { t } = useI18n();
  React.useSyncExternalStore(viewerRegistry.subscribe, viewerRegistry.getSnapshot);
  const [failedId, setFailedId] = React.useState<string | null>(null);
  const [failedChoice, setFailedChoice] = React.useState(false);
  const [optionsOpen, setOptionsOpen] = React.useState(false);
  React.useEffect(() => { if (props.active === false) setOptionsOpen(false); }, [props.active]);
  // Keep local paths and ephemeral file grants out of contributed viewers and links.
  if (props.fileUrl?.startsWith(LOCAL_PREVIEW_PREFIX)) {
    return <DispatcherWrapper>
      <ViewerBoundary key={JSON.stringify([props.tabId, props.fileUrl, props.libraryId, props.reloadToken ?? 0])}
        fallback={<div role="alert">{t('viewer.dispatcher.localFailed')}</div>}>
        <LocalFilePreview source={props.fileUrl} tabId={props.tabId} libraryId={props.libraryId}
          active={props.active !== false} reloadToken={props.reloadToken ?? 0} />
      </ViewerBoundary>
    </DispatcherWrapper>;
  }
  const csv = isCsvFile(props);
  // No viewer, including a contributed one, may start with a stale signed URL.
  if (props.loading) {
    return <DispatcherWrapper aria-busy="true">
      {props.fileType === 'text' && (!csv || props.viewerId === builtInViewerId('text')) && <div {...textSurface} aria-busy="true" />}
    </DispatcherWrapper>;
  }
  const choice = resolveViewerContribution(props, props.viewerId);
  const candidates = choice.candidates.map((viewer) => ({
    id: viewer.id,
    title: isBuiltInViewerId(viewer.id) ? t(viewerKindMessage[viewer.fileTypes[0]]) : viewer.title,
  }));
  const choiceError = failedChoice ? t('viewer.dispatcher.choiceFailed') : '';
  const requested = choice.selected;
  const failed = Boolean(requested && failedId === requested.id);
  const selected = failed ? viewerRegistry.get(choice.fallbackId) : requested;
  const effectiveId = selected?.id ?? choice.fallbackId;
  const builtIn = isBuiltInViewerId(effectiveId);
  const effectiveType = selected && builtIn ? selected.fileTypes[0] : props.fileType;
  const View = selected?.View ?? BuiltInDispatcher;
  const unavailable = choice.missingRequested || failed;
  const canChoose = Boolean(props.onSelectViewer && (choice.candidates.length > 1 || unavailable));
  const comicOptions = props.fileType === 'comic';
  const optionsDialog = comicOptions || csv;
  const hasViewerHeader = !optionsDialog && (canChoose || unavailable || failedChoice);
  const viewerActive = props.active !== false && !(optionsOpen && (comicOptions || !builtIn));
  const externalComic = comicOptions && effectiveId !== choice.fallbackId;
  const choose = (id: string, remember = false) => {
    try { props.onSelectViewer?.(id, remember); setFailedChoice(false); setOptionsOpen(false); }
    catch { setFailedChoice(true); if (optionsDialog) setOptionsOpen(true); }
  };
  const fallback = <div role="alert">{t('viewer.dispatcher.crashed')}<a href={props.fileUrl ?? undefined} target="_blank" rel="noopener noreferrer">{t('viewer.dispatcher.openOriginal')}</a>{optionsDialog && <ViewerOptionsButton />}</div>;
  return <ViewerOptionsContext.Provider value={optionsDialog && canChoose ? { open: () => setOptionsOpen(true), unavailable } : null}>
  <CsvViewModeContext.Provider value={csv && canChoose ? { current: effectiveId, choose } : null}>
  <DispatcherWrapper aria-busy={props.loading || undefined} data-viewer-header={hasViewerHeader || undefined}>
    {!optionsDialog && canChoose && <div className="viewer-selector">
      <label>{t('viewer.dispatcher.viewer')} <select aria-label={t('viewer.dispatcher.choose')} value={props.viewerId ?? choice.fallbackId} onChange={event => choose(event.target.value)}>
        {choice.missingRequested && <option value={props.viewerId}>{t('viewer.dispatcher.unavailable')}</option>}
        {candidates.map(viewer => <option key={viewer.id} value={viewer.id}>{viewer.title}</option>)}
      </select></label>
      <button onClick={() => choose(effectiveId, true)}>{t('viewer.dispatcher.setDefault')}</button>
      {failed && <button onClick={() => setFailedId(null)}>{t('viewer.dispatcher.retry')}</button>}
    </div>}
    {!optionsDialog && unavailable && <div role="status">{t('viewer.dispatcher.fallback')}</div>}
    {!optionsDialog && choiceError && <div role="alert">{choiceError}</div>}
    <ViewerContributionContext.Provider value={resourceViewerId(effectiveId, effectiveType ?? 'other') ?? undefined}>
      <ViewerBoundary key={`${effectiveId}:${props.viewerGeneration ?? 0}`} fallback={fallback} onError={() => { if (effectiveId !== choice.fallbackId) setFailedId(effectiveId); }}>
        {externalComic ? <div className="comic-plugin-content"><View {...props} active={viewerActive} /></div>
          : <View {...props} fileType={effectiveType} active={viewerActive} />}
      </ViewerBoundary>
    </ViewerContributionContext.Provider>
    {externalComic && canChoose && <FloatingViewerDock label={t('viewer.dispatcher.comic')} title={props.fileName || t('viewer.dispatcher.comic')} icon="book" placement="right" hideIdentity><ViewerOptionsButton /></FloatingViewerDock>}
    {csv && !builtIn && <CsvViewModes />}
    {optionsDialog && canChoose && <ViewerOptionsDialog csv={csv} visible={optionsOpen && props.active !== false}
      currentId={effectiveId} candidates={candidates} unavailable={unavailable} failed={failed} error={choiceError}
      onChoose={choose} onClose={() => setOptionsOpen(false)} onRetry={() => { setFailedId(null); setOptionsOpen(false); }} />}
  </DispatcherWrapper>
  </CsvViewModeContext.Provider>
  </ViewerOptionsContext.Provider>;
};

function LocalFilePreview({ source, tabId, libraryId, active, reloadToken }: {
  source: string; tabId: string; libraryId: number | null; active: boolean; reloadToken: number;
}) {
  const { t } = useI18n();
  const [result, setResult] = React.useState<LocalFilePreviewSource | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [csvText, setCsvText] = React.useState(false);
  React.useEffect(() => {
    const owner = { source, tabId, libraryId, reloadToken };
    let cancelled = false;
    let current: LocalFilePreviewSource | undefined;
    // Claim a detached player only after StrictMode's effect replay.
    queueMicrotask(() => {
      if (cancelled) return;
      void openLocalPreview(owner).then(value => {
        if (cancelled) return detachLocalPreview(owner, value);
        current = value;
        setResult(value);
      }, () => { if (!cancelled) setFailed(true); });
    });
    return () => {
      cancelled = true;
      if (current) detachLocalPreview(owner, current);
    };
  }, [source, tabId, libraryId, reloadToken, csvText]);

  if (failed) return <div role="alert">{t('viewer.dispatcher.localFailed')}</div>;
  if (!result) return <div aria-busy="true" />;
  const { type, url, name, size } = result;
  const common = { url, fileName: name, tabId, active, reloadToken,
    nodeId: null, accountScope: null, contentRevision: null, libraryId: null };
  switch (type) {
    case 'image': return <ImageViewer {...common} />;
    case 'video': return <VideoViewer {...common} libraryId={libraryId} />;
    case 'audio': return <LocalAudioPreview url={url} name={name} tabId={tabId} libraryId={libraryId} />;
    case 'pdf': return <PdfViewer {...common} localFileSize={size} />;
    case 'spreadsheet': return <SpreadsheetViewer {...common} localFileSize={size} />;
    case 'text': {
      const text = size > LOCAL_TEXT_EDITOR_BYTES ? <LocalTextPages url={url} size={size} />
        : <TextViewer {...common} localFileSize={size} localEditable={result.editable} />;
      if (!isCsvFileName(name) || size > MAX_WORKBOOK_BYTES) return text;
      // Reopen the local grant after an edit so the range matches the current file size.
      const choose = (id: string) => afterLocalEdits([tabId], () => {
        setResult(null);
        setCsvText(id === builtInViewerId('text'));
      });
      return <CsvViewModeContext.Provider value={{ current: builtInViewerId(csvText ? 'text' : 'spreadsheet'), choose }}>
        {csvText ? text : <SpreadsheetViewer {...common} format="csv" localFileSize={size} />}
      </CsvViewModeContext.Provider>;
    }
    default: return <div role="alert">{t('viewer.dispatcher.unsupported')}</div>;
  }
}

export default FileDispatcher;
