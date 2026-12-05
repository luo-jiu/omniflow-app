import { useToolActivity } from '@/features/tool-workspace/retained-workspace-store';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { mediaStartInput } from '../../../electron/service/embedded-browser/contracts/media-selection';
import React from 'react';
import { Button, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import FfmpegStatus from './FfmpegStatus';
import styled from 'styled-components';
import type { SelectedTreeNode } from '@/features/file-explorer';
import { LibraryNodePickerModal } from '@/features/file-explorer';
import { useMediaSaveDestination } from '@/features/media-tools/use-media-save-destination';
import {
  getDesktopDefaultDownloadDirectory,
  pickDownloadDirectoryFromDesktop,
} from '@/features/file-explorer/services/desktop-download.api';
import { getFileLink } from '@/features/file-explorer/services/file.api';
import { useResourceImportToLibrary } from '@/features/embedded-browser/resources/hooks/useResourceImportToLibrary';
import ToolWorkspaceSaveTarget, { MediaDestinationPicker } from '@/features/tool-workspace/ToolWorkspaceSaveTarget';
import {
  Panel,
  WorkspaceBody,
  WorkspaceHeader,
} from '@/features/tool-workspace/styles';
import {
  processLibraryMediaFile,
  releaseMediaStart, reserveMediaStart,
  type LibraryMediaToolOperation,
} from './services/media-tool.api';

interface LibraryMediaToolProps {
  libraryId: number;
  request: {
    id: number;
    node: SelectedTreeNode;
  } | null;
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
}

const MediaHeader = styled(WorkspaceHeader)`
  align-items: center;
  flex-wrap: wrap;
`;

const ToolPanel = styled(Panel)`
  display: flex;
  flex-direction: column;
  gap: 12px;

  .source-card {
    display: grid;
    grid-template-columns: 38px minmax(0, 1fr) auto;
    gap: 10px;
    align-items: center;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--app-border);
  }

  .source-icon {
    display: inline-flex;
    width: 38px;
    height: 38px;
    align-items: center;
    justify-content: center;
    border-radius: 8px;
    background: color-mix(in srgb, var(--semi-color-primary-light-default) 76%, var(--app-bg));
    color: var(--semi-color-primary);
    font-size: 18px;
  }

  .source-main {
    min-width: 0;
  }

  .source-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    font-weight: 700;
    color: var(--app-text);
  }

  .source-meta { color: var(--app-text-muted); font-size: 12px; margin-top: 3px; }
  .destination { padding: 0; border: none; }
  .empty-state { display: flex; align-items: center; flex-flow: column; gap: 10px; padding: 24px 12px; text-align: center; }
  .empty-state strong { font-size: 15px; }
  .empty-state p { margin: 0 0 5px; color: var(--app-text-muted); font-size: 13px; }
  .action-row { display: flex; align-items: center; flex-wrap: wrap; gap: 12px 24px; }
  .action { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .format { color: var(--app-text-muted); font-size: 12px; }

`;

function normalizeExt(ext?: string | null) {
  return String(ext || '').trim().toLowerCase().replace(/^\./, '');
}

function buildDisplayName(node: SelectedTreeNode) {
  const ext = normalizeExt(node.ext);
  const name = String(node.name || '').trim() || 'media';
  if (!ext || name.toLowerCase().endsWith(`.${ext}`)) {
    return name;
  }
  return `${name}.${ext}`;
}

type MediaNode = Pick<SelectedTreeNode, 'type' | 'ext' | 'mimeType'>;

function isVideoNode(node: MediaNode | null) {
  if (!node || node.type !== 'file') return false;
  if (String(node.mimeType || '').toLowerCase().startsWith('video/')) return true;
  return ['mp4', 'mkv', 'mov', 'webm', 'avi', 'm4v', 'flv', 'wmv', 'ts'].includes(normalizeExt(node.ext));
}

function isAudioNode(node: MediaNode | null) {
  if (!node || node.type !== 'file') return false;
  if (String(node.mimeType || '').toLowerCase().startsWith('audio/')) return true;
  return ['mp3', 'm4a', 'aac', 'flac', 'wav', 'ogg', 'opus', 'wma', 'aiff'].includes(normalizeExt(node.ext));
}

const LibraryMediaTool: React.FC<LibraryMediaToolProps> = ({
  libraryId,
  onRefreshDirectory,
  request,
}) => {
  const { t } = useI18n();
  const [picked, setPicked] = React.useState<{ library: number; requestId?: number; node: SelectedTreeNode } | null>(null);
  const [sourcePicker, setSourcePicker] = React.useState(false);
  const [ffmpegReady, setFfmpegReady] = React.useState(false);
  const [dismissedId, setDismissedId] = React.useState<number>();
  const visible = React.useContext(WorkspaceVisibilityContext);
  const sourceNode = picked && picked.library === libraryId && picked.requestId === request?.id ? picked.node : request?.id !== dismissedId ? request?.node ?? null : null;
  const [runningOperation, setRunningOperation] = React.useState<LibraryMediaToolOperation | null>(null);
  const {
    saveTargetType, setSaveTargetType, internalDirectory, confirmDirectory, rememberedNodeId, restoringDirectory,
    storage, verifyStorageProvider, isCurrentScope,
  } = useMediaSaveDestination(libraryId);
  const [localOutputDirectory, setLocalOutputDirectory] = React.useState('');
  const [defaultLocalOutputDirectory, setDefaultLocalOutputDirectory] = React.useState('');
  const [internalPickerVisible, setInternalPickerVisible] = React.useState(false);
  const [internalPathRequired, setInternalPathRequired] = React.useState(false);
  const {
    cleanupTaskTempImportDirectory,
    createTaskTempImportDirectory,
    importOutputToLibrary,
  } = useResourceImportToLibrary({
    libraryId,
    isCurrentScope,
    onImportSuccess: async ({ parentId }) => {
      await onRefreshDirectory?.(parentId);
    },
  });

  const [completedSource, setCompletedSource] = React.useState<{ node: SelectedTreeNode; requestId?: number } | null>(null);
  useToolActivity(Boolean(sourceNode || runningOperation),
    sourceNode && completedSource?.node === sourceNode && completedSource.requestId === request?.id && !runningOperation ? () => {
      setPicked(null);
      setDismissedId(request?.id);
      setCompletedSource(null);
    } : undefined);

  const sourceName = sourceNode ? buildDisplayName(sourceNode) : '';
  const sourceIsVideo = isVideoNode(sourceNode);
  const sourceIsAudio = isAudioNode(sourceNode);
  const isLocalSaveTarget = saveTargetType === 'local';
  const loadingDestination = !isLocalSaveTarget && (restoringDirectory || Boolean(internalDirectory && !storage.value));
  const internalTargetMissing = !isLocalSaveTarget && !loadingDestination && !internalDirectory;
  const localOutputPathHint = localOutputDirectory || defaultLocalOutputDirectory || t('media.tool.defaultDirectory');
  const savePathDisplay = saveTargetType === 'local'
    ? localOutputPathHint
    : (internalDirectory?.pathLabel || (loadingDestination ? t('files.picker.loading') : ''));

  React.useEffect(() => {
    let cancelled = false;
    void getDesktopDefaultDownloadDirectory()
      .then((directoryPath) => {
        if (!cancelled && directoryPath) {
          setDefaultLocalOutputDirectory(directoryPath);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  React.useEffect(() => {
    setInternalPathRequired(false);
  }, [internalDirectory, saveTargetType]);

  const pickSavePath = React.useCallback(async () => {
    if (saveTargetType === 'local') {
      try {
        const result = await pickDownloadDirectoryFromDesktop();
        if (!result.canceled && result.directoryPath) {
          setLocalOutputDirectory(result.directoryPath);
          Toast.success(t('media.tool.selectedLocal'));
        }
      } catch {
        Toast.error(t('media.tool.pickDestinationError'));
      }
      return;
    }
    setInternalPickerVisible(true);
  }, [saveTargetType, t]);

  const toggleSaveTargetType = () => setSaveTargetType(isLocalSaveTarget ? 'internal' : 'local');

  const runOperation = React.useCallback(async (operation: LibraryMediaToolOperation) => {
    if (!sourceNode) {
      Toast.warning(t('media.tool.needMedia'));
      return;
    }
    if (operation === 'compress-video' && !sourceIsVideo) {
      Toast.warning(t('media.tool.needVideo'));
      return;
    }
    if (operation === 'extract-audio' && !sourceIsVideo && !sourceIsAudio) {
      Toast.warning(t('media.tool.needMedia'));
      return;
    }
    if (saveTargetType === 'internal' && !internalDirectory) {
      setInternalPathRequired(true);
      Toast.warning(t('media.tool.needDestination'));
      return;
    }

    setCompletedSource(null);
    setRunningOperation(operation);
    let tempOutputDirectory = '';
    let startId: string | undefined;
    try {
      startId = await reserveMediaStart({ libraryId, operation, inputs: [mediaStartInput({ source: 'library', name: sourceName })] });
      const storageProvider = saveTargetType === 'internal' ? await verifyStorageProvider() : undefined;
      const outputDirectoryPath = saveTargetType === 'internal'
        ? await createTaskTempImportDirectory()
        : (localOutputDirectory || defaultLocalOutputDirectory || undefined);
      tempOutputDirectory = saveTargetType === 'internal' ? outputDirectoryPath || '' : '';
      if (!isCurrentScope()) throw new Error(t('upload.confirm.targetChanged'));

      const inputUrl = await getFileLink(sourceNode.id, sourceNode.libraryId || libraryId, 120);
      const result = await processLibraryMediaFile({
        libraryId,
        startId,
        inputFileName: sourceName,
        inputUrl,
        operation,
        outputDirectoryPath,
      });
      if (!result.outputPath) {
        throw new Error(t('media.tool.noOutput'));
      }

      if (saveTargetType === 'internal') {
        if (!internalDirectory) {
          throw new Error(t('media.tool.needDestination'));
        }
        const stagingDirectory = tempOutputDirectory;
        tempOutputDirectory = '';
        await importOutputToLibrary(result.outputPath, {
          id: internalDirectory.node.id,
          pathLabel: internalDirectory.pathLabel,
          storageProvider,
        }, stagingDirectory);
        setCompletedSource({ node: sourceNode, requestId: request?.id });
        return;
      }

      setCompletedSource({ node: sourceNode, requestId: request?.id });
      Toast.success(operation === 'extract-audio' ? t('media.tool.audioComplete') : t('media.tool.videoComplete'));
    } catch (error: any) {
      if (tempOutputDirectory) {
        await cleanupTaskTempImportDirectory(tempOutputDirectory);
      }
      Toast.error(error?.message || t('media.tool.failed'));
    } finally {
      void releaseMediaStart(startId);
      setRunningOperation(null);
    }
  }, [
    cleanupTaskTempImportDirectory,
    createTaskTempImportDirectory,
    defaultLocalOutputDirectory,
    importOutputToLibrary,
    internalDirectory,
    libraryId,
    localOutputDirectory,
    saveTargetType,
    verifyStorageProvider,
    isCurrentScope,
    sourceIsAudio,
    sourceIsVideo,
    sourceName,
    sourceNode,
    request?.id,
    t,
  ]);

  return (
    <>
      <MediaHeader>
        <div className="header-title">{t('media.tool.title')}</div>
        <FfmpegStatus onAvailabilityChange={setFfmpegReady} />
      </MediaHeader>
      <WorkspaceBody>
        <ToolPanel>
          {sourceNode ? <div className="source-card">
            <span className="source-icon"><OutlineIcon name={sourceIsVideo ? 'file-video' : 'file-audio'} /></span>
            <div className="source-main">
              <div className="source-name" title={sourceName}>{sourceName}</div>
              <div className="source-meta">{sourceNode.mimeType || normalizeExt(sourceNode.ext).toUpperCase()}</div>
            </div>
            <Button size="small" disabled={Boolean(runningOperation)} onClick={() => setSourcePicker(true)}>{t('media.tool.change')}</Button>
          </div> : <div className="empty-state">
            <span className="source-icon"><OutlineIcon name="file-video" /></span>
            <strong>{t('media.tool.empty')}</strong>
            <p>{t('media.tool.emptyHint')}</p>
            <Button theme="solid" type="primary" onClick={() => setSourcePicker(true)}>{t('media.tool.pick')}</Button>
          </div>}
          {sourceNode && <>
            <ToolWorkspaceSaveTarget className="destination" internalPathRequired={internalPathRequired} internalTargetMissing={internalTargetMissing}
              isLocalSaveTarget={isLocalSaveTarget} onPickSavePath={pickSavePath} onToggleSaveTargetType={toggleSaveTargetType}
              savePathDisplay={savePathDisplay} storage={storage} disabled={Boolean(runningOperation)} />
            <div className="action-row">
              {(sourceIsVideo || sourceIsAudio) && <div className="action">
                <Button icon={<OutlineIcon name="music" />} disabled={!ffmpegReady || loadingDestination || Boolean(runningOperation)}
                  loading={runningOperation === 'extract-audio'} onClick={() => void runOperation('extract-audio')}>{t('media.tool.extract')}</Button>
                <span className="format">{t('media.tool.audioFormat')}</span>
              </div>}
              {sourceIsVideo && <div className="action">
                <Button icon={<OutlineIcon name="file-video" />} disabled={!ffmpegReady || loadingDestination || Boolean(runningOperation)}
                  loading={runningOperation === 'compress-video'} onClick={() => void runOperation('compress-video')}>{t('media.tool.compress')}</Button>
                <span className="format">{t('media.tool.videoFormat')}</span>
              </div>}
            </div>
          </>}
        </ToolPanel>
      </WorkspaceBody>
      <LibraryNodePickerModal displayMode="files" title={t('media.tool.pick')} libraryId={libraryId} visible={visible && sourcePicker}
        selectionDisabledReason={({ node }) => isAudioNode(node) || isVideoNode(node) ? undefined : 'media.tool.needMedia'}
        onCancel={() => setSourcePicker(false)} onConfirm={({ node }) => {
          setPicked({ library: libraryId, requestId: request?.id, node: { ...node, key: String(node.id) } });
          setSourcePicker(false);
        }} />
      {visible && internalPickerVisible && !isLocalSaveTarget && <MediaDestinationPicker
        key={libraryId}
        libraryId={libraryId}
        storage={storage}
        title={t('media.tool.pickDestination')}
        initialNodeId={rememberedNodeId}
        onCancel={() => setInternalPickerVisible(false)}
        onConfirm={(selection, provider) => {
          confirmDirectory(selection, provider);
          setInternalPickerVisible(false);
        }}
      />}
    </>
  );
};

export default LibraryMediaTool;
