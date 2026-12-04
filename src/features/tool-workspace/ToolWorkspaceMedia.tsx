import FfmpegStatus from '@/features/media-tools/FfmpegStatus';
import { useI18n } from '@/shared/i18n/react';
import { dispatchWithFeedback } from '@/features/embedded-browser/external-tools/services/dispatch-with-feedback';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import styled from 'styled-components';
import {
  Button,
  Empty,
  Input,
  Popover,
} from '@douyinfe/semi-ui';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';

import {
  LibraryNodePickerModal,
  type LibraryNodePickerSelection,
} from '@/features/file-explorer';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import {
  listEmbeddedBrowserEnabledExternalTools,
  subscribeEmbeddedBrowserExternalToolsUpdated,
} from '@/features/embedded-browser/external-tools/services/embedded-browser-external-tool.api';
import {
  createManualMergePair,
  formatBytes,
  formatResourceTitle,
  mergeCapturedResources,
  formatCaptureProcessingError,
  transcodeCapturedResource,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource-panel-actions';
import {
  isHttpResource,
} from '@/features/embedded-browser/resources/services/embedded-browser-resource-request';
import {
  getDesktopDefaultDownloadDirectory,
  pickDownloadDirectoryFromDesktop,
} from '@/features/file-explorer/services/desktop-download.api';
import { findMergeableResourcePair } from '@/features/embedded-browser/resources/model/embedded-browser-resource.presentation';
import { useResourceImportToLibrary } from '@/features/embedded-browser/resources/hooks/useResourceImportToLibrary';

import ToolWorkspaceHls from './ToolWorkspaceHls';
import ToolWorkspaceMpd from './ToolWorkspaceMpd';
import ToolWorkspaceSaveTarget from './ToolWorkspaceSaveTarget';
import { useHlsDownloadTask } from './hooks/useHlsDownloadTask';
import { useMpdDownloadTask } from './hooks/useMpdDownloadTask';
import type {
  ToolWorkspaceMediaHlsRequest,
  ToolWorkspaceMediaMpdRequest,
  ToolWorkspaceMediaMode,
} from './types';
import {
  Panel,
  WorkspaceBody,
  WorkspaceHeader,
} from './styles';
import { buttonStyles, selectedItemStyles } from '@/components/ui/theme-foundation-styles';

const CaptureHeader = styled(WorkspaceHeader)`
  flex-wrap: wrap;
  align-items: center;
  h2 { margin: 0; font-size: 20px; line-height: 1.3; }
  > * { min-width: 0; max-width: 100%; }
`;

const MediaResourceList = styled.div`
  border: 1px solid var(--app-border);
  border-radius: 8px;
  overflow: hidden;

  .media-row {
    display: grid;
    grid-template-columns: minmax(154px, 1fr) 78px 84px 100px;
    gap: 8px;
    align-items: center;
    padding: 8px 9px;
    border-bottom: 1px solid color-mix(in srgb, var(--app-border) 72%, transparent);
  }

  .media-row:last-child {
    border-bottom: none;
  }

  .media-title {
    min-width: 0;
    font-size: 11px;
    font-weight: 700;
    color: var(--app-text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .media-meta {
    font-size: 10px;
    color: var(--app-text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;

const ToolModeSwitch = styled(SegmentedControl)`
  width: fit-content;

  ${TextSegmentButton} {
    min-height: 30px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.15;
  }
`;

const MediaActionComposer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;

  .operations-lane {
    display: grid;
    gap: 8px;
  }

  .operations-lane {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
  }

  .action-cluster {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-height: 44px;
    padding: 8px 9px;
    border-radius: 8px;
    border: 1px solid color-mix(in srgb, var(--app-border) 86%, transparent);
    background: color-mix(in srgb, var(--app-bg) 84%, var(--app-bg-elevated));
  }

  .merge-cluster {
    background: color-mix(in srgb, #f2a93a 8%, var(--app-bg));
  }

  .transcode-cluster {
    background: color-mix(in srgb, #2f6fed 8%, var(--app-bg));
    align-items: center;
  }

  .transcode-controls {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .cluster-label {
    display: inline-flex;
    align-items: center;
    font-size: 11px;
    font-weight: 700;
    color: var(--app-text);
    white-space: nowrap;
  }

  .semi-button {
    min-height: 30px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 11px;
  }

  .semi-tag {
    font-size: 10px;
  }

  .transcode-type-block {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .transcode-format-label {
    font-size: 10px;
    color: var(--app-text-muted);
    white-space: nowrap;
  }

  .transcode-format-input {
    width: 98px;
  }

  .transcode-presets {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .transcode-pill {
    ${buttonStyles('secondary')}
    height: 24px;
    border: 1px solid color-mix(in srgb, var(--app-border) 82%, transparent);
    border-radius: 999px;
    padding: 0 8px;
    font-size: 10px;
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease;
  }

  .transcode-pill.active {
    ${selectedItemStyles}
    border-color: var(--app-accent);
  }

  @media (max-width: 1400px) {
    .operations-lane {
      grid-template-columns: 1fr;
    }
  }
`;

type MediaProcessingToolProps = {
  activeMode: ToolWorkspaceMediaMode;
  hlsRequest: ToolWorkspaceMediaHlsRequest | null;
  libraryId: number;
  mpdRequest: ToolWorkspaceMediaMpdRequest | null;
  onModeChange: (mode: ToolWorkspaceMediaMode) => void;
  resources: EmbeddedBrowserCapturedResource[];
  onRefreshDirectory?: (directoryId: number) => Promise<void> | void;
};

type MediaSaveTargetType = 'local' | 'internal';

type MediaOutputTargetSnapshot = {
  cleanupOutputDirectory: () => Promise<void>;
  outputDirectoryPath?: string;
  persistOutput: (outputPath: string) => Promise<void>;
};

function normalizeMediaTranscodeFormat(input: string) {
  const normalized = String(input || '').trim().replace(/^\.+/, '').toLowerCase();
  if (!/^[a-z0-9]{1,12}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

const ToolWorkspaceMedia: React.FC<MediaProcessingToolProps> = ({
  activeMode,
  hlsRequest,
  libraryId,
  mpdRequest,
  onModeChange,
  onRefreshDirectory,
  resources,
}) => {
  const { locale, t } = useI18n();
  const { toast: Toast, writeText } = useBrowserWindowFeedback();
  const [merging, setMerging] = React.useState(false);
  const [transcoding, setTranscoding] = React.useState(false);
  const [transcodeFormatDraft, setTranscodeFormatDraft] = React.useState('m4a');
  const [saveTargetType, setSaveTargetType] = React.useState<MediaSaveTargetType>('local');
  const [localOutputDirectory, setLocalOutputDirectory] = React.useState('');
  const [defaultLocalOutputDirectory, setDefaultLocalOutputDirectory] = React.useState('');
  const [internalDirectory, setInternalDirectory] = React.useState<LibraryNodePickerSelection | null>(null);
  const [internalPickerVisible, setInternalPickerVisible] = React.useState(false);
  const [internalPathRequired, setInternalPathRequired] = React.useState(false);
  const [externalToolOptions, setExternalToolOptions] = React.useState<EmbeddedBrowserExternalToolOption[]>([]);
  const {
    cleanupTaskTempImportDirectory,
    createTaskTempImportDirectory,
    importOutputToLibrary,
  } = useResourceImportToLibrary({
    libraryId,
    onImportSuccess: async ({ parentId }) => {
      await onRefreshDirectory?.(parentId);
    },
  });

  const mergePair = React.useMemo(() => (
    createManualMergePair(resources) || findMergeableResourcePair(resources)
  ), [resources]);

  const isLocalSaveTarget = saveTargetType === 'local';
  const internalTargetMissing = saveTargetType === 'internal' && !internalDirectory;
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
    setInternalDirectory(null);
    setInternalPickerVisible(false);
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
      return resources;
    }
    if (activeMode === 'hls-download') {
      return hlsRequest ? [hlsRequest.resource] : [];
    }
    return mpdRequest ? [mpdRequest.resource] : [];
  }, [activeMode, hlsRequest, mpdRequest, resources]);
  const sendableExternalToolResources = React.useMemo(
    () => activeExternalToolResources.filter((resource) => isHttpResource(resource)),
    [activeExternalToolResources],
  );
  const canSendToExternalTools = externalToolOptions.length > 0 && sendableExternalToolResources.length > 0;

  const externalToolMenuItems = React.useMemo<ContextMenuItem[]>(() => (
    externalToolOptions.map((tool) => ({
      key: tool.key,
      label: tool.label,
      onClick: () => {
        void dispatchWithFeedback(tool, sendableExternalToolResources, Toast);
      },
    }))
  ), [Toast, externalToolOptions, sendableExternalToolResources]);

  const createMediaOutputTargetSnapshot = React.useCallback(async (
    operation: 'merge' | 'transcode' | 'hls' | 'mpd',
  ): Promise<MediaOutputTargetSnapshot> => {
    const currentSaveTargetType = saveTargetType;
    const currentInternalDirectory = internalDirectory;
    const currentLocalOutputDirectory = localOutputDirectory || undefined;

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
      throw new Error(t('media.tool.needDestination'));
    }

    const taskOutputDirectoryPath = await createTaskTempImportDirectory();
    let handedToImporter = false;
    return {
      cleanupOutputDirectory: async () => {
        if (!handedToImporter) await cleanupTaskTempImportDirectory(taskOutputDirectoryPath);
      },
      outputDirectoryPath: taskOutputDirectoryPath,
      persistOutput: async (outputPath: string) => {
        handedToImporter = true;
        await importOutputToLibrary(outputPath, {
          id: currentInternalDirectory.node.id,
          pathLabel: currentInternalDirectory.pathLabel,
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
    saveTargetType,
  ]);

  const hlsTask = useHlsDownloadTask({
    hlsRequest,
    createOutputTargetSnapshot: async () => await createMediaOutputTargetSnapshot('hls'),
    outputDirectoryPath: localOutputDirectory || undefined,
    onPersistOutput: async () => undefined,
  });

  const mpdTask = useMpdDownloadTask({
    mpdRequest,
    createOutputTargetSnapshot: async () => await createMediaOutputTargetSnapshot('mpd'),
    onPersistOutput: async () => undefined,
  });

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

  const handleMerge = React.useCallback(async () => {
    if (!mergePair) {
      Toast.warning(t('capture.panel.mergeNeedsPair'));
      return;
    }
    if (saveTargetType === 'internal' && !internalDirectory) {
      setInternalPathRequired(true);
      Toast.warning(t('media.tool.needDestination'));
      return;
    }
    setMerging(true);
    let outputProduced = false;
    let outputTarget: MediaOutputTargetSnapshot | null = null;
    try {
      outputTarget = await createMediaOutputTargetSnapshot('merge');
      const result = await mergeCapturedResources(mergePair, {
        outputDirectoryPath: outputTarget.outputDirectoryPath,
        suppressSuccessToast: true,
        useSystemSaveDialog: false,
      });
      if (result?.cancelled) {
        await outputTarget.cleanupOutputDirectory();
        return;
      }
      if (!result?.outputPath) {
        await outputTarget.cleanupOutputDirectory();
        Toast.error(t('media.tool.noOutput'));
        return;
      }
      outputProduced = true;
      await outputTarget.persistOutput(result.outputPath);
    } catch (error: any) {
      if (outputTarget && !outputProduced) {
        await outputTarget.cleanupOutputDirectory();
      }
      Toast.error((outputProduced && error?.message) || formatCaptureProcessingError(error?.message, locale, t('capture.panel.mergeFailed')));
    } finally {
      setMerging(false);
    }
  }, [Toast, createMediaOutputTargetSnapshot, internalDirectory, locale, mergePair, saveTargetType, t]);

  const handleTranscode = React.useCallback(async () => {
    if (resources.length === 0) {
      Toast.warning(t('capture.panel.selectProcess'));
      return;
    }
    if (resources.length > 1) {
      Toast.warning(t('capture.feedback.convertOne'));
      return;
    }
    const [resource] = resources;
    if (!resource) {
      return;
    }
    if (saveTargetType === 'internal' && !internalDirectory) {
      setInternalPathRequired(true);
      Toast.warning(t('media.tool.needDestination'));
      return;
    }
    const outputFormat = normalizeMediaTranscodeFormat(transcodeFormatDraft);
    if (!outputFormat) {
      Toast.warning(t('capture.feedback.invalidFormat'));
      return;
    }
    setTranscoding(true);
    let outputProduced = false;
    let outputTarget: MediaOutputTargetSnapshot | null = null;
    try {
      outputTarget = await createMediaOutputTargetSnapshot('transcode');
      const result = await transcodeCapturedResource(resource, outputFormat, {
        outputDirectoryPath: outputTarget.outputDirectoryPath,
        suppressSuccessToast: true,
        useSystemSaveDialog: false,
      });
      if (result?.cancelled) {
        await outputTarget.cleanupOutputDirectory();
        return;
      }
      if (!result?.outputPath) {
        await outputTarget.cleanupOutputDirectory();
        Toast.error(t('media.tool.noOutput'));
        return;
      }
      outputProduced = true;
      await outputTarget.persistOutput(result.outputPath);
    } catch (error: any) {
      if (outputTarget && !outputProduced) {
        await outputTarget.cleanupOutputDirectory();
      }
      Toast.error((outputProduced && error?.message) || formatCaptureProcessingError(error?.message, locale, t('capture.feedback.convertFailed')));
    } finally {
      setTranscoding(false);
    }
  }, [
    Toast,
    createMediaOutputTargetSnapshot,
    internalDirectory,
    resources,
    saveTargetType,
    locale,
    t,
    transcodeFormatDraft,
  ]);

  const handleTranscodeFormatChange = React.useCallback((value: string) => {
    setTranscodeFormatDraft(String(value || '').trimStart().replace(/^\.+/, '').slice(0, 12));
  }, []);

  const normalizedTranscodeFormat = React.useMemo(() => (
    normalizeMediaTranscodeFormat(transcodeFormatDraft) || ''
  ), [transcodeFormatDraft]);

  const toggleSaveTargetType = React.useCallback(() => {
    setSaveTargetType((current) => (current === 'local' ? 'internal' : 'local'));
  }, []);

  const handlePickSavePath = React.useCallback(() => {
    if (saveTargetType === 'local') {
      void handlePickLocalOutputDirectory();
      return;
    }
    setInternalPickerVisible(true);
  }, [handlePickLocalOutputDirectory, saveTargetType]);

  const savePathDisplay = saveTargetType === 'local'
    ? localOutputPathHint
    : (internalDirectory?.pathLabel || '');

  const destination = <ToolWorkspaceSaveTarget
    internalPathRequired={internalPathRequired}
    internalTargetMissing={internalTargetMissing}
    isLocalSaveTarget={isLocalSaveTarget}
    onPickSavePath={handlePickSavePath}
    onToggleSaveTargetType={toggleSaveTargetType}
    savePathDisplay={savePathDisplay}
  />;
  const modes = ([
    ['resources', t('media.capture.direct'), resources.length > 0],
    ['hls-download', 'M3U8', Boolean(hlsRequest)],
    ['mpd-download', 'MPD', Boolean(mpdRequest)],
  ] as const).filter(([mode, , available]) => mode === activeMode || available);

  return (
    <>
      <CaptureHeader>
        <h2>{t(activeMode === 'hls-download' ? 'media.hls.page' : 'media.capture.title')}</h2>
        <FfmpegStatus />
      </CaptureHeader>
      <WorkspaceBody>
        {modes.length > 1 && <ToolModeSwitch role="group" aria-label={t('media.capture.mode')}>
          {modes.map(([mode, label, available]) => <TextSegmentButton key={mode}
            aria-pressed={activeMode === mode} disabled={!available} onClick={() => onModeChange(mode)}>{label}</TextSegmentButton>)}
        </ToolModeSwitch>}
        {activeMode !== 'hls-download' && destination}
        {activeMode === 'resources' ? (
          <>
            <Panel>
              <div className="panel-title">处理动作</div>
              <div className="panel-desc">
                这里先承接已经抓到的单个或成对媒体资源。类型输入仅支持 1-12 位字母或数字
                （例如 mp3、m4a、mp4）；ffmpeg 不支持时会直接报错。
              </div>
              <MediaActionComposer>
                <div className="operations-lane">
                  <div className="action-cluster merge-cluster">
                    <Button loading={merging} disabled={!mergePair} type="primary" onClick={() => void handleMerge()}>
                      {t(isLocalSaveTarget ? 'media.tool.mergeSave' : 'media.tool.mergeImport')}
                    </Button>
                    {canSendToExternalTools ? (
                      <Popover
                        trigger="click"
                        showArrow={false}
                        position="bottomLeft"
                        content={(
                          <ContextMenu
                            items={externalToolMenuItems}
                            className="directory-context-menu"
                          />
                        )}
                      >
                        <Button>{t('capture.card.sendTo')}</Button>
                      </Popover>
                    ) : null}
                    <span className={`merge-status ${mergePair ? 'ok' : ''}`}>
                      {mergePair && 'networkTracks' in mergePair
                        ? t('capture.merge.inspectTracks')
                        : t(mergePair ? 'capture.merge.pairReady' : 'capture.merge.noPair')}
                    </span>
                  </div>
                  <div className="action-cluster transcode-cluster">
                    <span className="cluster-label">转格式</span>
                    <div className="transcode-controls">
                      <div className="transcode-type-block">
                        <span className="transcode-format-label">类型</span>
                        <Input
                          className="transcode-format-input"
                          value={transcodeFormatDraft}
                          placeholder="mp3 / m4a / mp4"
                          onChange={handleTranscodeFormatChange}
                        />
                      </div>
                      <div className="transcode-presets">
                        {['m4a', 'mp3', 'mp4'].map((format) => (
                          <button
                            key={format}
                            type="button"
                            className={`transcode-pill ${normalizedTranscodeFormat === format ? 'active' : ''}`}
                            aria-pressed={normalizedTranscodeFormat === format}
                            disabled={transcoding}
                            onClick={() => setTranscodeFormatDraft(format)}
                          >
                            {format}
                          </button>
                        ))}
                      </div>
                    </div>
                    <Button loading={transcoding} disabled={resources.length !== 1} onClick={() => void handleTranscode()}>
                      {t(isLocalSaveTarget ? 'media.tool.convertSave' : 'media.tool.convertImport')}
                    </Button>
                  </div>
                </div>
              </MediaActionComposer>
            </Panel>

            <Panel>
              <div className="panel-title">已送入资源</div>
              <div className="panel-desc">
                这里不重新筛选、不改后缀、不替换资源，只展示从抓包面板送来的原始条目。
              </div>
              {resources.length === 0 ? (
                <Empty
                  title="还没有媒体资源"
                  description="回到浏览器资源面板，勾选资源后点击“处理已选”。"
                />
              ) : (
                <MediaResourceList>
                  {resources.map((resource) => (
                    <div className="media-row" key={resource.id}>
                      <div className="media-title" title={resource.url}>{formatResourceTitle(resource)}</div>
                      <div className="media-meta">{resource.streamType || resource.kind}</div>
                      <div className="media-meta">{resource.contentLength ? formatBytes(resource.contentLength) : '未知大小'}</div>
                      <div className="media-meta">{resource.source}{resource.ext ? ` · .${resource.ext}` : ''}</div>
                    </div>
                  ))}
                </MediaResourceList>
              )}
            </Panel>
          </>
        ) : activeMode === 'hls-download' ? (
          <ToolWorkspaceHls
            task={hlsTask}
            destination={destination}
            isLocal={isLocalSaveTarget}
            externalTools={externalToolOptions}
            onCopyFailed={() => {
              void writeText((hlsTask.hlsTaskStatus.failedFragments || []).map((value) => `#${value}`).join(', ')).then(() => {
                Toast.success(t('capture.feedback.failedSegmentsCopied'));
              }).catch(() => Toast.error(t('capture.feedback.copyFailed')));
            }}
            onCopyPlan={() => {
              if (!hlsTask.hlsRequest) {
                return;
              }
              void writeText(JSON.stringify(hlsTask.hlsRequest.plan, null, 2)).then(() => {
                Toast.success(t('capture.manifest.copiedPlan'));
              }).catch(() => Toast.error(t('capture.feedback.copyFailed')));
            }}
            onExternalTool={async (toolKey) => {
              if (!hlsTask.hlsRequest) {
                Toast.error(t('capture.external.resource'));
                return;
              }
              await dispatchResourceToExternalTool(toolKey, hlsTask.hlsRequest.resource);
            }}
          />
        ) : (
          <ToolWorkspaceMpd
            audioRepresentationOptions={mpdTask.audioRepresentationOptions}
            disableSaveAction={false}
            externalToolOptions={externalToolOptions}
            mpdRequest={mpdTask.mpdRequest}
            mpdTaskStatus={mpdTask.mpdTaskStatus}
            savingMpd={mpdTask.savingMpd}
            saveActionLabel={t(isLocalSaveTarget ? 'media.tool.downloadSave' : 'media.tool.downloadImport')}
            selectedAudioRepresentationId={mpdTask.selectedAudioRepresentationId}
            selectedVideoRepresentationId={mpdTask.selectedVideoRepresentationId}
            videoRepresentationOptions={mpdTask.videoRepresentationOptions}
            onCopyPlan={() => {
              if (!mpdTask.mpdRequest) {
                return;
              }
              void writeText(JSON.stringify(mpdTask.mpdRequest.plan, null, 2)).then(() => {
                Toast.success(t('capture.manifest.copiedPlan'));
              }).catch(() => Toast.error(t('capture.feedback.copyFailed')));
            }}
            onDispatchExternalTool={async (toolKey) => {
              if (!mpdTask.mpdRequest) {
                Toast.error(t('capture.external.resource'));
                return;
              }
              await dispatchResourceToExternalTool(toolKey, mpdTask.mpdRequest.resource);
            }}
            onSaveMpd={mpdTask.handlers.onSaveMpd}
            onSetSelectedAudioRepresentationId={mpdTask.handlers.onSetSelectedAudioRepresentationId}
            onSetSelectedVideoRepresentationId={mpdTask.handlers.onSetSelectedVideoRepresentationId}
          />
        )}
      </WorkspaceBody>

      <LibraryNodePickerModal
        visible={internalPickerVisible}
        libraryId={libraryId}
        displayMode="folders"
        title="选择资源库目录"
        confirmText="导入到此目录"
        onCancel={() => setInternalPickerVisible(false)}
        onConfirm={(selection) => {
          setInternalDirectory(selection);
          setInternalPathRequired(false);
          setInternalPickerVisible(false);
        }}
      />
    </>
  );
};

export default ToolWorkspaceMedia;
