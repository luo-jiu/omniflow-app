import { useCallback, useMemo, useRef } from 'react';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { hlsFragmentSourceId } from '../../../electron/service/embedded-browser/processing/hls-media-selection';
import ToolWorkspaceHls from './ToolWorkspaceHls';
import { hlsManifestUrls, useHlsDownloadTask } from './hooks/useHlsDownloadTask';
import { describeHlsPlaylistProgress, useHlsPlaylistAction } from './hls-playlist-presentation';
import { ManifestPlaylistRow, ManifestPlaylistTable, type PlaylistRowControls, type PlaylistSelection } from './ManifestPlaylistTable';
import { useToolActivity } from './retained-workspace-store';
import type { HlsWorkspaceDestination, ToolWorkspaceMediaHlsRequest } from './types';

type CommonProps = {
  isLocal: boolean;
  destination: HlsWorkspaceDestination;
  loadingDestination: boolean;
  outputDirectoryPath?: string;
  createOutputTargetSnapshot: NonNullable<Parameters<typeof useHlsDownloadTask>[0]['createOutputTargetSnapshot']>;
  externalTools: EmbeddedBrowserExternalToolOption[];
  onExternalTool: (key: EmbeddedBrowserExternalToolOption['key'], resource: EmbeddedBrowserCapturedResource) => Promise<void>;
};

type PlaylistRowProps = CommonProps & PlaylistRowControls & {
  request: ToolWorkspaceMediaHlsRequest;
  visible: boolean;
  destinationHistory: NonNullable<Parameters<typeof useHlsDownloadTask>[0]['destinationHistory']>;
  ambiguousSources?: ReadonlySet<string>;
};

function HlsPlaylistRow({ request, visible, destination, destinationHistory,
  playlistKey, label, expanded, detailOutlet, detailId, onSelect, onRemove,
  ambiguousSources, createOutputTargetSnapshot, outputDirectoryPath, onExternalTool, ...display }: PlaylistRowProps) {
  const { t } = useI18n();
  const { toast, writeText } = useBrowserWindowFeedback();
  const task = useHlsDownloadTask({
    hlsRequest: request, ambiguousSources, createOutputTargetSnapshot, outputDirectoryPath, destination, destinationHistory,
    showFragmentDetails: visible && expanded, onPersistOutput: async () => undefined,
  });
  const action = useHlsPlaylistAction(task, display.loadingDestination);
  useToolActivity(true, task.hlsTaskStatus.state === 'success' && !task.configurationLocked ? () => onRemove(playlistKey) : undefined);
  if (!visible) return null;
  const progress = describeHlsPlaylistProgress(task, t);
  const target = task.hlsTaskDestination ?? (task.hlsTaskStatus.state === 'idle' && !task.configurationLocked ? destination : undefined);
  return <ManifestPlaylistRow playlistKey={playlistKey} label={label} expanded={expanded} detailId={detailId} detailOutlet={detailOutlet}
    onSelect={onSelect} onRemove={onRemove} format="m3u8" resource={request.resource} state={task.hlsTaskStatus.state}
    target={target} action={action} locked={task.configurationLocked} progress={progress} live={Boolean(task.isLive)}>
    <ToolWorkspaceHls task={task} {...display} onCopyFailed={() => {
      void writeText((task.hlsTaskStatus.failedFragments ?? []).map(value => '#' + value).join(', '))
        .then(() => toast.success(t('capture.feedback.failedSegmentsCopied')))
        .catch(() => toast.error(t('capture.feedback.copyFailed')));
    }} onExternalTool={key => onExternalTool(key, request.resource)} />
  </ManifestPlaylistRow>;
}

// Older host snapshots have only the manifest URL. A shared rendition cannot identify its parent playlist.
function sharedSources(requests: readonly ToolWorkspaceMediaHlsRequest[]) {
  const seen = new Map<string, Set<string>>();
  const shared = new Map<string, Set<string>>();
  for (const request of requests) {
    const tab = request.resource.tabId;
    const tabSources = seen.get(tab) ?? new Set<string>();
    const duplicates = shared.get(tab) ?? new Set<string>();
    for (const source of new Set(hlsManifestUrls(request).map(hlsFragmentSourceId))) {
      if (tabSources.has(source)) duplicates.add(source);
      tabSources.add(source);
    }
    seen.set(tab, tabSources);
    shared.set(tab, duplicates);
  }
  return shared;
}

export default function HlsPlaylistWorkspace({ requests, activeKey, visible, onSelect, onRemove, ...common }: CommonProps & PlaylistSelection<ToolWorkspaceMediaHlsRequest>) {
  const destinationHistory = useRef<PlaylistRowProps['destinationHistory']>(new Map());
  const remove = useCallback((key: string) => {
    destinationHistory.current.delete(key);
    onRemove(key);
  }, [onRemove]);
  const ambiguous = useMemo(() => sharedSources(requests), [requests]);
  return <ManifestPlaylistTable format="m3u8" requests={requests} activeKey={activeKey} visible={visible}
    onSelect={onSelect} onRemove={remove} renderRow={(request, controls) =>
      <HlsPlaylistRow {...common} {...controls} visible={visible} request={request} destinationHistory={destinationHistory.current}
        ambiguousSources={ambiguous.get(request.resource.tabId)} />} />;
}
