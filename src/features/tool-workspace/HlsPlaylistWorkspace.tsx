import { useToolActivity } from './retained-workspace-store';
import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@douyinfe/semi-ui';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { hlsFragmentSourceId } from '../../../electron/service/embedded-browser/processing/hls-media-selection';
import ToolWorkspaceHls from './ToolWorkspaceHls';
import { hlsManifestUrls, useHlsDownloadTask } from './hooks/useHlsDownloadTask';
import { describeHlsPlaylistProgress, useHlsPlaylistAction } from './hls-playlist-presentation';
import { PlaylistFiller, PlaylistTablePanel, PlaylistWorkspace } from './HlsPlaylistWorkspace.styles';
import { WorkspaceLabel } from './styles';
import { hlsWorkspaceKey, type HlsWorkspaceDestination, type ToolWorkspaceMediaHlsRequest } from './types';

type CommonProps = {
  isLocal: boolean;
  destination: HlsWorkspaceDestination;
  loadingDestination: boolean;
  outputDirectoryPath?: string;
  createOutputTargetSnapshot: NonNullable<Parameters<typeof useHlsDownloadTask>[0]['createOutputTargetSnapshot']>;
  externalTools: EmbeddedBrowserExternalToolOption[];
  onExternalTool: (key: EmbeddedBrowserExternalToolOption['key'], resource: EmbeddedBrowserCapturedResource) => Promise<void>;
};

type PlaylistRowProps = CommonProps & {
  request: ToolWorkspaceMediaHlsRequest;
  playlistKey: string;
  label: string;
  visible: boolean;
  expanded: boolean;
  detailOutlet: HTMLDivElement | null;
  detailId: string;
  onSelect: (key: string | null) => void;
  onRemove: (key: string) => void;
  destinationHistory: NonNullable<Parameters<typeof useHlsDownloadTask>[0]['destinationHistory']>;
  ambiguousSources?: ReadonlySet<string>;
};

function HlsPlaylistRow({ request, playlistKey, label, visible, expanded, detailOutlet, detailId, onSelect, onRemove, destination, destinationHistory,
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
  const toggleDetail = () => onSelect(expanded ? null : playlistKey);
  const target = task.hlsTaskDestination ?? (task.hlsTaskStatus.state === 'idle' && !task.configurationLocked ? destination : undefined);
  const targetLabel = target ? t(target.kind === 'local' ? 'media.hls.destinationLocal' : 'media.hls.destinationInternal') : '—';
  const targetTitle = target?.path ? [targetLabel, target.path, target.storageProvider].filter(Boolean).join(' · ') : target && targetLabel;
  const removeLabel = t('media.capture.selectionList.remove', { name: label });
  return <>
    <tr className={expanded ? 'is-selected' : undefined} data-hls-key={playlistKey}
      onClick={event => { if (!(event.target as Element).closest('button')) toggleDetail(); }}>
      <th scope="row">
        <button type="button" className="playlist-name" aria-expanded={expanded} aria-controls={detailId}
          aria-label={label} title={label} onClick={toggleDetail}>
          <span aria-hidden="true">{getFileNodeIcon('m3u8', request.resource.name, { previewKind: 'video' })}</span>
          <span className="playlist-name-text">{label}</span>
          <IconChevronRightStroked className="playlist-chevron" aria-hidden="true" />
        </button>
      </th>
      <td className="playlist-progress-cell" data-state={task.hlsTaskStatus.state}>
        <div className="playlist-progress-line">
          <span className="playlist-status" title={progress.label}>{progress.label}</span>
          {progress.count && <span className="playlist-count">{progress.count}</span>}
        </div>
        <progress aria-label={label} aria-valuetext={[progress.label, progress.count].filter(Boolean).join(' · ')}
          max={progress.max} value={progress.value} />
      </td>
      <td className="playlist-destination-cell" title={targetTitle}>{targetLabel}</td>
      <td className="playlist-action-cell">
        <div className="playlist-actions" data-live={task.isLive}>
          <Button size="small" type={action.danger ? 'danger' : 'primary'} theme="light" title={action.label}
            disabled={action.disabled} loading={action.busy} onClick={action.onClick}>{action.label}</Button>
          <button type="button" className="playlist-remove" aria-label={removeLabel} title={removeLabel}
            disabled={task.configurationLocked} onClick={() => onRemove(playlistKey)}>
            <OutlineIcon name="trash" variant="rounded" inheritColor />
          </button>
        </div>
      </td>
    </tr>
    {expanded && detailOutlet && createPortal(<ToolWorkspaceHls task={task} {...display} onCopyFailed={() => {
      void writeText((task.hlsTaskStatus.failedFragments ?? []).map(value => '#' + value).join(', '))
        .then(() => toast.success(t('capture.feedback.failedSegmentsCopied')))
        .catch(() => toast.error(t('capture.feedback.copyFailed')));
    }} onExternalTool={key => onExternalTool(key, request.resource)} />, detailOutlet)}
  </>;
}

function playlistLocation(resource: EmbeddedBrowserCapturedResource) {
  let host = '';
  let directories: string[] = [];
  let urlName = '';
  try {
    const url = new URL(resource.url);
    host = url.host;
    if (url.protocol !== 'data:') {
      directories = url.pathname.split('/').filter(Boolean).map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      });
      urlName = directories.pop() || '';
    }
  } catch {
    // Synthetic manifests can have a captured filename without a network location.
  }
  const capturedName = resource.name?.includes('://') ? undefined : resource.name?.split(/[?#]/, 1)[0].split(/[/\\]/).pop();
  const fileName = capturedName?.trim() || urlName || 'M3U8';
  return { host, directories, fileName };
}

function playlistRows(requests: readonly ToolWorkspaceMediaHlsRequest[]) {
  const locations = requests.map(request => playlistLocation(request.resource));
  const commonDirectories = new Map<string, string[]>();
  const pathCounts = new Map<string, number>();
  for (const { directories, fileName } of locations) {
    const previous = commonDirectories.get(fileName);
    if (previous) {
      let shared = 0;
      while (shared < previous.length && previous[shared] === directories[shared]) shared++;
      commonDirectories.set(fileName, previous.slice(0, shared));
    } else {
      commonDirectories.set(fileName, directories);
    }
    const path = [...directories, fileName].join('/');
    pathCounts.set(path, (pathCounts.get(path) ?? 0) + 1);
  }
  const occurrences = new Map<string, number>();
  return locations.map(({ directories, fileName, host }, index) => {
    // Present just the filename until a directory or a host is needed to distinguish it.
    const shared = commonDirectories.get(fileName)?.length ?? 0;
    const shortPath = [...directories.slice(shared), fileName].join('/');
    const fullPath = [...directories, fileName].join('/');
    const name = host && (pathCounts.get(fullPath) ?? 0) > 1 ? host + '/' + shortPath : shortPath;
    const occurrence = (occurrences.get(name) ?? 0) + 1;
    occurrences.set(name, occurrence);
    const request = requests[index];
    return { request, key: hlsWorkspaceKey(request.resource), label: occurrence > 1 ? name + ' (' + occurrence + ')' : name };
  });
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

export default function HlsPlaylistWorkspace({ requests, activeKey, onSelect, onRemove, visible, ...common }: CommonProps & {
  requests: readonly ToolWorkspaceMediaHlsRequest[]; activeKey: string | null; onSelect: (key: string | null) => void;
  onRemove: (key: string) => void; visible: boolean;
}) {
  const { t } = useI18n();
  const detailId = useId();
  const [detailOutlet, setDetailOutlet] = useState<HTMLDivElement | null>(null);
  const destinationHistory = useRef<PlaylistRowProps['destinationHistory']>(new Map());
  const remove = useCallback((key: string) => {
    destinationHistory.current.delete(key);
    onRemove(key);
  }, [onRemove]);
  const rows = useMemo(() => playlistRows(requests), [requests]);
  const ambiguous = useMemo(() => sharedSources(requests), [requests]);
  if (!visible && requests.length === 0) return null;
  const expanded = rows.some(row => row.key === activeKey);
  const title = t('media.hls.playlists');

  return <PlaylistWorkspace hidden={!visible} data-expanded={expanded}>
    <WorkspaceLabel as="h3" className="playlist-heading">{title}</WorkspaceLabel>
    <PlaylistTablePanel>
      <table aria-label={title}>
        <thead><tr>
          <th scope="col">{t('media.capture.selectionList.name', { count: requests.length })}</th>
          <th scope="col" className="playlist-progress-column">{t('media.hls.progressColumn')}</th>
          <th scope="col" className="playlist-destination-column">{t('media.capture.saveLocation')}</th>
          <th scope="col" className="playlist-action-column">{t('media.capture.selectionList.actions')}</th>
        </tr></thead>
        <tbody>{rows.map(({ request, key, label }) =>
          <HlsPlaylistRow key={key} {...common} request={request} playlistKey={key} label={label}
            visible={visible} expanded={activeKey === key} detailId={detailId} detailOutlet={detailOutlet}
            onSelect={onSelect} onRemove={remove} destinationHistory={destinationHistory.current}
            ambiguousSources={ambiguous.get(request.resource.tabId)} />)}</tbody>
      </table>
      {visible && <PlaylistFiller aria-hidden="true" data-first-row={requests.length % 2 === 0 ? 'plain' : 'stripe'} />}
    </PlaylistTablePanel>
    <div id={detailId} className="hls-playlist-detail-outlet" ref={setDetailOutlet} />
  </PlaylistWorkspace>;
}
