import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { useToolActivity } from './retained-workspace-store';
import FfmpegStatus from '@/features/media-tools/FfmpegStatus';
import { releaseMediaStart, reserveMediaStart } from '@/features/media-tools/services/media-tool.api';
import { mediaStartInput } from '../../../electron/service/embedded-browser/contracts/media-selection';
import { useI18n } from '@/shared/i18n/react';
import { dispatchWithFeedback } from '@/features/embedded-browser/external-tools/services/dispatch-with-feedback';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import styled from 'styled-components';
import { Button } from '@douyinfe/semi-ui';
import { CompactActionSelect } from '@/components/ui/compact-select';
import { PageTabs } from '@/components/ui/page-tabs';

import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import LibraryNodePickerModal from '@/features/file-explorer/components/library-node-picker-modal';
import { useMediaSaveDestination } from '@/features/media-tools/use-media-save-destination';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import {
  listEmbeddedBrowserEnabledExternalTools,
  subscribeEmbeddedBrowserExternalToolsUpdated,
} from '@/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api';
import {
  formatResourceTitle,
  formatCaptureProcessingError,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource-panel-actions';
import {
  isHttpResource,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource-request';
import {
  getDesktopDefaultDownloadDirectory,
  pickDownloadDirectoryFromDesktop,
} from '@/features/file-explorer/services/desktop-download.api';
import { isLibraryTreeDrag, takeLibraryTreeDrag } from '@/features/file-transfer/model/library-tree-drag';
import { useResourceImportToLibrary } from '@/features/embedded-browser/resources/hooks/useResourceImportToLibrary';

import { canCompressProcessingInput, canMergeProcessingInputs, compressProcessingInput, extractProcessingInput, mergeProcessingInputs, transcodeProcessingInput } from './media-processing-input';
import { libraryInputs, type MediaProcessingQueue } from './media-processing-queue';
import { CapturedMediaSelectionList, type MediaProcessingTableRow } from './CapturedMediaSelectionList';
import HlsPlaylistWorkspace from './HlsPlaylistWorkspace';
import MpdPlaylistWorkspace from './MpdPlaylistWorkspace';
import VideoSubtitleTool from './VideoSubtitleTool';
import ToolWorkspaceSaveTarget, { MediaDestinationPicker } from './ToolWorkspaceSaveTarget';
import type {
  HlsWorkspaceSelection,
  MpdWorkspaceSelection,
  ToolWorkspaceMediaMode,
} from './types';
import {
  MediaFieldLabel,
  WorkspaceBody,
  WorkspaceHeader,
} from './styles';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { workspaceScrollbarStyles } from '@/components/ui/workspace-scrollbar';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';

const CapturePage = styled.div`
  ${workspaceScrollbarStyles}
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: auto;
`;

const CaptureHeader = styled(WorkspaceHeader)`
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  h2 { margin: 0; font-size: 20px; line-height: 1.3; }
  > * { min-width: 0; max-width: 100%; }
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-inline-start: auto;
  }
`;

const CaptureSetup = styled.div`
  flex: none;
  padding: 8px 14px 0;
  container: capture-setup / inline-size;
`;

const CaptureBody = styled(WorkspaceBody)`
  flex: 1 0 auto;
  overflow: visible;
  padding-block: 6px 10px;
  gap: 8px;
`;

const FormatSettings = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;

  .pick-media {
    margin-inline-start: auto;
    border-radius: var(--app-radius-medium);
  }

  .format-fields {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 100%;
  }
  .format-input {
    box-sizing: border-box;
    width: 8em;
    max-width: 100%;
    padding: 5px 8px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--form-fill, var(--app-bg));
    color: var(--app-text);
    font: inherit;
    font-size: 13px;
    ${focusVisibleStyles}
  }
`;

const transcodePresets = ['m4a', 'mp3', 'mp4'] as const;
type TranscodeFormatChoice = typeof transcodePresets[number] | 'custom';

type MediaProcessingToolProps = HlsWorkspaceSelection & MpdWorkspaceSelection & {
  activeMode: ToolWorkspaceMediaMode;
  libraryId: number;
  onModeChange: (mode: ToolWorkspaceMediaMode) => void;
  queue: MediaProcessingQueue;
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
};

type FileAction = 'merge' | 'transcode' | 'audio' | 'video' | 'compress';

type MediaOutputTargetSnapshot = {
  cleanupOutputDirectory: () => Promise<void>;
  stagedForImport?: boolean;
  outputDirectoryPath?: string;
  persistOutput: (outputPath: string) => Promise<void>;
};

function normalizeMediaTranscodeFormat(input: string) {
  const normalized = String(input || '').trim().replace(/^\.+/, '').toLowerCase();
  if (!/^[a-z0-9]{1,12}$/.test(normalized)) {
    return '';
  }
  return normalized;
}

const ToolWorkspaceMedia: React.FC<MediaProcessingToolProps> = ({
  activeMode,
  hlsRequests, activeHlsKey, onSelectHls, onRemoveHls,
  libraryId,
  mpdRequests, activeMpdKey, onSelectMpd, onRemoveMpd,
  onModeChange,
  onRefreshDirectory,
  queue,
}) => {
  const { locale, t } = useI18n();
  const visible = React.useContext(WorkspaceVisibilityContext);
  const formatLabelId = React.useId();
  const panelId = React.useId();
  const { toast: Toast } = useBrowserWindowFeedback();
  const [runningAction, setRunningAction] = React.useState<FileAction | null>(null);
  const [pickingMedia, setPickingMedia] = React.useState(false);
  const [ffmpegReady, setFfmpegReady] = React.useState(false);
  const [formatChoice, setFormatChoice] = React.useState<TranscodeFormatChoice>('m4a');
  const [customFormat, setCustomFormat] = React.useState('');
  const transcodeFormat = formatChoice === 'custom' ? customFormat : formatChoice;
  const {
    saveTargetType, setSaveTargetType, internalDirectory, confirmDirectory, rememberedNodeId, restoringDirectory,
    storage, verifyStorageProvider, isCurrentScope,
  } = useMediaSaveDestination(libraryId);
  const [localOutputDirectory, setLocalOutputDirectory] = React.useState('');
  const [defaultLocalOutputDirectory, setDefaultLocalOutputDirectory] = React.useState('');
  const [internalPickerVisible, setInternalPickerVisible] = React.useState(false);
  const [internalPathRequired, setInternalPathRequired] = React.useState(false);
  const [externalToolOptions, setExternalToolOptions] = React.useState<EmbeddedBrowserExternalToolOption[]>([]);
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

  const { entries, dispatch } = queue;
  const checked = React.useMemo(() => entries.filter(entry => entry.checked), [entries]);
  const selectedIds = React.useMemo(() => new Set(checked.map(entry => entry.id)), [checked]);
  const inputs = React.useMemo(() => checked.map(entry => entry.input), [checked]);
  const canMerge = canMergeProcessingInputs(inputs);
  const canCompress = inputs.length === 1 && canCompressProcessingInput(inputs[0]) && ffmpegReady;
  const rows = React.useMemo(() => entries.map<MediaProcessingTableRow>(({ id, input }) => {
    if (input.source === 'library') {
      return { id, name: input.name, type: t(`capture.card.label.${input.role}`), format: input.ext.toUpperCase(),
        source: t('media.tool.library'), size: input.fileSize, mimeType: input.mimeType, parentBuiltInType: input.parentBuiltInType };
    }
    const { resource } = input;
    return { id, name: formatResourceTitle(resource), title: resource.url, type: t(`capture.card.label.${resource.streamType || resource.kind}`),
      format: resource.ext?.toUpperCase() || resource.mimeType?.split(';')[0].trim(),
      source: t(`capture.card.label.${resource.source}`), size: resource.contentLength, mimeType: resource.mimeType,
      mediaRole: resource.streamType };
  }), [entries, t]);

  const handleTreeDrop = (event: React.DragEvent) => {
    const nodes = takeLibraryTreeDrag(event.dataTransfer, libraryId);
    if (!nodes) return;
    event.preventDefault();
    event.stopPropagation();
    const added = libraryInputs(nodes);
    if (added.length) dispatch({ type: 'add', inputs: added });
    if (added.length < nodes.length) Toast.warning(t('media.capture.dropMediaOnly'));
  };

  const isLocalSaveTarget = saveTargetType === 'local';
  const loadingDestination = !isLocalSaveTarget && (restoringDirectory || Boolean(internalDirectory && !storage.value));
  const processing = runningAction !== null || loadingDestination;
  const internalTargetMissing = !isLocalSaveTarget && !loadingDestination && !internalDirectory;
  const localOutputPathHint = localOutputDirectory || defaultLocalOutputDirectory || t('media.tool.defaultDirectory');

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
    setInternalPickerVisible(false);
    setPickingMedia(false);
    setInternalPathRequired(false);
  }, [libraryId]);

  React.useEffect(() => {
    if (saveTargetType !== 'internal' || internalDirectory) {
      setInternalPathRequired(false);
    }
  }, [internalDirectory, saveTargetType]);

  React.useEffect(() => {
    let cancelled = false;
    const loadExternalToolOptions = async () => {
      try {
        const nextOptions = await listEmbeddedBrowserEnabledExternalTools();
        if (!cancelled) {
          setExternalToolOptions(nextOptions);
        }
      } catch {
        if (!cancelled) {
          setExternalToolOptions([]);
        }
      }
    };
    void loadExternalToolOptions();
    const unsubscribe = subscribeEmbeddedBrowserExternalToolsUpdated(() => {
      void loadExternalToolOptions();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const dispatchResourceToExternalTool = React.useCallback(async (
    toolKey: EmbeddedBrowserExternalToolOption['key'],
    resource: EmbeddedBrowserCapturedResource,
  ) => {
    const tool = externalToolOptions.find((item) => item.key === toolKey);
    if (tool) await dispatchWithFeedback(tool, [resource], Toast);
  }, [Toast, externalToolOptions]);

  const activeExternalToolResources = React.useMemo<EmbeddedBrowserCapturedResource[]>(() => {
    if (activeMode === 'resources') {
      if (inputs.some(input => input.source === 'library')) return [];
      return inputs.flatMap(input => input.source === 'capture' ? input.resource : []);
    }
    return [];
  }, [activeMode, inputs]);
  const sendableExternalToolResources = React.useMemo(
    () => activeExternalToolResources.filter((resource) => isHttpResource(resource)),
    [activeExternalToolResources],
  );
  const canSendToExternalTools = externalToolOptions.length > 0 && sendableExternalToolResources.length > 0;

  const createMediaOutputTargetSnapshot = React.useCallback(async (
    operation: FileAction | 'hls' | 'mpd',
  ): Promise<MediaOutputTargetSnapshot> => {
    const currentSaveTargetType = saveTargetType;
    const currentInternalDirectory = internalDirectory;
    const currentLocalOutputDirectory = localOutputDirectory || defaultLocalOutputDirectory || undefined;

    if (currentSaveTargetType === 'local') {
      return {
        cleanupOutputDirectory: async () => undefined,
        outputDirectoryPath: currentLocalOutputDirectory,
        persistOutput: async () => {
          Toast.success(t('media.tool.outputSaved', { operation }));
        },
      };
    }

    if (!currentInternalDirectory) {
      setInternalPathRequired(true);
      throw new Error(t('media.tool.needDestination'));
    }

    const storageProvider = await verifyStorageProvider();
    const taskOutputDirectoryPath = await createTaskTempImportDirectory();
    if (!isCurrentScope()) {
      await cleanupTaskTempImportDirectory(taskOutputDirectoryPath);
      throw new Error(t('upload.confirm.targetChanged'));
    }
    let handedToImporter = false;
    return {
      cleanupOutputDirectory: async () => {
        if (!handedToImporter) await cleanupTaskTempImportDirectory(taskOutputDirectoryPath);
      },
      outputDirectoryPath: taskOutputDirectoryPath,
      stagedForImport: true,
      persistOutput: async (outputPath: string) => {
        handedToImporter = true;
        await importOutputToLibrary(outputPath, {
          id: currentInternalDirectory.node.id,
          pathLabel: currentInternalDirectory.pathLabel,
          storageProvider,
        }, taskOutputDirectoryPath);
      },
    };
  }, [
    Toast,
    cleanupTaskTempImportDirectory,
    createTaskTempImportDirectory,
    importOutputToLibrary,
    t,
    internalDirectory,
    localOutputDirectory,
    defaultLocalOutputDirectory,
    saveTargetType,
    verifyStorageProvider, isCurrentScope,
  ]);

  const snapshotHlsTarget = React.useCallback(() => createMediaOutputTargetSnapshot('hls'), [createMediaOutputTargetSnapshot]);

  const snapshotMpdTarget = React.useCallback(() => createMediaOutputTargetSnapshot('mpd'), [createMediaOutputTargetSnapshot]);
  const destination = isLocalSaveTarget
    ? { kind: 'local' as const, path: localOutputDirectory || defaultLocalOutputDirectory }
    : { kind: 'library' as const, path: internalDirectory?.pathLabel || '', storageProvider: storage.value || undefined };

  useToolActivity(entries.length > 0 || hlsRequests.length > 0 || mpdRequests.length > 0
    || Boolean(runningAction) || Boolean(customFormat.trim()));
  const handlePickLocalOutputDirectory = React.useCallback(async () => {
    try {
      const result = await pickDownloadDirectoryFromDesktop();
      if (result.canceled || !result.directoryPath) {
        return;
      }
      setLocalOutputDirectory(result.directoryPath);
      Toast.success(t('media.tool.selectedLocal'));
    } catch (error: any) {
      Toast.error((locale === 'zh-CN' && error?.message) || t('media.tool.pickDestinationError'));
    }
  }, [Toast, locale, t]);

  async function handleFileAction(action: FileAction) {
    if (processing || (action === 'merge' ? !canMerge : inputs.length !== 1)) return;
    if (action === 'compress' && !canCompress) return;
    if (internalTargetMissing) {
      setInternalPathRequired(true);
      Toast.warning(t('media.tool.needDestination'));
      return;
    }

    const outputFormat = normalizeMediaTranscodeFormat(transcodeFormat);
    if (action === 'transcode' && !outputFormat) {
      Toast.warning(t('capture.feedback.invalidFormat'));
      return;
    }

    setRunningAction(action);
    let outputProduced = false;
    let outputTarget: MediaOutputTargetSnapshot | null = null;
    let startId: string | undefined;
    try {
      startId = await reserveMediaStart({
        libraryId, operation: action, inputs: inputs.map(item => mediaStartInput(item.source === 'library' ? item
          : { source: 'capture', tabId: item.resource.tabId, resourceId: item.resource.id })),
      });
      outputTarget = await createMediaOutputTargetSnapshot(action);
      const directory = outputTarget.outputDirectoryPath;
      let result;
      if (action === 'merge') {
        result = await mergeProcessingInputs(inputs, directory, startId);
      } else if (action === 'compress') {
        result = await compressProcessingInput(inputs[0], directory, startId);
      } else if (action === 'transcode') {
        result = await transcodeProcessingInput(inputs[0], outputFormat, directory, startId);
      } else {
        result = await extractProcessingInput(inputs[0], action, directory, startId);
      }
      if (result?.cancelled) return;
      if (!result?.outputPath) {
        Toast.error(t('media.tool.noOutput'));
        return;
      }
      outputProduced = true;
      await outputTarget.persistOutput(result.outputPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      const fallback = action === 'merge' ? 'capture.panel.mergeFailed'
        : action === 'transcode' ? 'capture.feedback.convertFailed' : action === 'compress' ? 'media.tool.failed' : 'media.capture.extractFailed';
      Toast.error(((!outputTarget || outputProduced) && message) || formatCaptureProcessingError(message, locale, t(fallback)));
    } finally {
      void releaseMediaStart(startId);
      try {
        if (outputTarget && !outputProduced) await outputTarget.cleanupOutputDirectory();
      } finally {
        setRunningAction(null);
      }
    }
  }

  const toggleSaveTargetType = () => setSaveTargetType(isLocalSaveTarget ? 'internal' : 'local');

  const handlePickSavePath = React.useCallback(() => {
    if (saveTargetType === 'local') {
      void handlePickLocalOutputDirectory();
      return;
    }
    setInternalPickerVisible(true);
  }, [handlePickLocalOutputDirectory, saveTargetType]);

  const savePathDisplay = saveTargetType === 'local'
    ? localOutputPathHint
    : (internalDirectory?.pathLabel || (loadingDestination ? t('files.picker.loading') : ''));

  const canExtract = inputs.length === 1 && !processing;
  const modes = [
    ['resources', t('media.capture.direct')],
    ['hls-download', t('media.capture.hlsMode')],
    ['mpd-download', t('media.capture.mpdMode')],
    ['subtitles', t('media.subtitles.tab')],
  ] as const;

  return (
    <CapturePage>
      <CaptureHeader>
        <h2>{t('media.capture.title')}</h2>
        <div className="header-actions">
          <PageTabs label={t('media.capture.mode')} panelId={panelId} items={modes}
            value={activeMode} onChange={onModeChange} />
          <FfmpegStatus onAvailabilityChange={setFfmpegReady} />
        </div>
      </CaptureHeader>
      {activeMode !== 'subtitles' && <CaptureSetup>
        <ToolWorkspaceSaveTarget
          embedded
          label={t('media.capture.saveLocation')}
          disabled={runningAction !== null}
          internalPathRequired={internalPathRequired}
          internalTargetMissing={internalTargetMissing}
          isLocalSaveTarget={isLocalSaveTarget}
          onPickSavePath={handlePickSavePath}
          onToggleSaveTargetType={toggleSaveTargetType}
          savePathDisplay={savePathDisplay}
          storage={storage}
        />
      </CaptureSetup>}
      <CaptureBody
        onDragOver={activeMode === 'resources' ? event => {
          if (!isLibraryTreeDrag(event.dataTransfer, libraryId)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
        } : undefined}
        onDrop={activeMode === 'resources' ? handleTreeDrop : undefined}
        role="tabpanel" tabIndex={0} id={panelId} aria-labelledby={`${panelId}-tab-${activeMode}`}>
        {activeMode === 'resources' ? (
          <>
            <FormatSettings>
              <MediaFieldLabel id={formatLabelId}>{t('media.capture.convertTo')}</MediaFieldLabel>
              <div className="format-fields">
                <SegmentedControl role="group" aria-labelledby={formatLabelId}>
                  {transcodePresets.map(format => (
                    <TextSegmentButton key={format} aria-pressed={formatChoice === format} disabled={runningAction === 'transcode'}
                      onClick={() => setFormatChoice(format)}>{format.toUpperCase()}</TextSegmentButton>
                  ))}
                  <TextSegmentButton aria-pressed={formatChoice === 'custom'} disabled={runningAction === 'transcode'}
                    onClick={() => setFormatChoice('custom')}>{t('media.capture.customFormat')}</TextSegmentButton>
                </SegmentedControl>
                {formatChoice === 'custom' &&
                  <input className="format-input" aria-label={t('media.capture.customExtension')}
                    placeholder={t('media.capture.extensionExample')} autoCapitalize="none" spellCheck={false} disabled={runningAction === 'transcode'}
                    value={customFormat} onChange={event => setCustomFormat(
                      event.target.value.trimStart().replace(/^\.+/, '').slice(0, 12),
                    )} />}
              </div>
              <Button className="pick-media" size="small" onClick={() => setPickingMedia(true)}>{t('media.tool.pick')}</Button>
            </FormatSettings>
            <CapturedMediaSelectionList rows={rows} selectedIds={selectedIds}
              onToggle={id => dispatch({ type: 'toggle', id })}
              onToggleAll={() => dispatch({ type: 'toggle-all' })}
              onRemove={id => dispatch({ type: 'remove', id })} actions={<>
              {canSendToExternalTools && (
                <CompactActionSelect label={t('capture.card.sendTo')} position="topRight"
                  options={externalToolOptions.map(tool => ({ value: tool.key, label: tool.label }))}
                  onChoose={key => {
                    const tool = externalToolOptions.find(item => item.key === key);
                    if (tool) void dispatchWithFeedback(tool, sendableExternalToolResources, Toast);
                  }} />
              )}
              <CompactActionSelect label={t(runningAction === 'audio' || runningAction === 'video'
                ? 'media.capture.extracting' : 'media.capture.extract')}
                disabled={!canExtract} position="topRight" options={[
                  { value: 'audio', label: t('media.capture.extractAudio'), icon: getFileNodeIcon('m4a') },
                  { value: 'video', label: t('media.capture.extractVideo'), icon: getFileNodeIcon('mp4') },
                ]} onChoose={(track: 'audio' | 'video') => void handleFileAction(track)} />
              <Button title={t('media.tool.videoFormat')} loading={runningAction === 'compress'} disabled={!canCompress || processing}
                onClick={() => void handleFileAction('compress')}>{t('media.tool.compress')}</Button>
              <Button loading={runningAction === 'merge'} disabled={!canMerge || processing}
                type="primary" theme="solid" onClick={() => void handleFileAction('merge')}>
                {t('media.capture.merge')}
              </Button>
              <Button loading={runningAction === 'transcode'} disabled={inputs.length !== 1 || processing}
                type="primary" theme="solid" onClick={() => void handleFileAction('transcode')}>
                {t('media.capture.convert')}
              </Button>
            </>} />
          </>
        ) : null}
        <VideoSubtitleTool key={`subtitles-${libraryId}`} active={activeMode === 'subtitles'} libraryId={libraryId}
          selected={inputs.length === 1 && inputs[0].source === 'library' ? inputs[0] : undefined} />
        <MpdPlaylistWorkspace key={`mpd-${libraryId}`} requests={mpdRequests} activeKey={activeMpdKey} onSelect={onSelectMpd} onRemove={onRemoveMpd}
          visible={activeMode === 'mpd-download'} destination={destination} loadingDestination={loadingDestination}
          createOutputTargetSnapshot={snapshotMpdTarget} externalTools={externalToolOptions} onExternalTool={dispatchResourceToExternalTool} />
        <HlsPlaylistWorkspace key={libraryId} requests={hlsRequests} activeKey={activeHlsKey} onSelect={onSelectHls} onRemove={onRemoveHls}
          destination={destination}
          visible={activeMode === 'hls-download'} loadingDestination={loadingDestination} isLocal={isLocalSaveTarget}
          outputDirectoryPath={localOutputDirectory || undefined} createOutputTargetSnapshot={snapshotHlsTarget}
          externalTools={externalToolOptions} onExternalTool={dispatchResourceToExternalTool} />
      </CaptureBody>

      {visible && pickingMedia && activeMode === 'resources' && <LibraryNodePickerModal
        displayMode="files" title={t('media.tool.pick')} libraryId={libraryId} visible
        selectionDisabledReason={({ node }) => libraryInputs([node]).length ? undefined : 'media.tool.needMedia'}
        onCancel={() => setPickingMedia(false)}
        onConfirm={({ node }) => {
          dispatch({ type: 'add', inputs: libraryInputs([node]) });
          setPickingMedia(false);
        }}
      />}
      {visible && internalPickerVisible && !isLocalSaveTarget && <MediaDestinationPicker
        key={libraryId}
        initialNodeId={rememberedNodeId}
        libraryId={libraryId}
        storage={storage}
        title={t('media.capture.chooseLibraryFolder')}
        confirmText={t('media.capture.importHere')}
        onCancel={() => setInternalPickerVisible(false)}
        onConfirm={(selection, provider) => {
          confirmDirectory(selection, provider);
          setInternalPathRequired(false);
          setInternalPickerVisible(false);
        }}
      />}
    </CapturePage>
  );
};

export default ToolWorkspaceMedia;
