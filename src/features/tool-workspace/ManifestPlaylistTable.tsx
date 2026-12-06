import { Fragment, useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@douyinfe/semi-ui';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { PlaylistFiller, PlaylistTablePanel, PlaylistWorkspace } from './HlsPlaylistWorkspace.styles';
import { WorkspaceLabel } from './styles';
import { playlistWorkspaceKey, type HlsWorkspaceDestination } from './types';

type PlaylistFormat = 'm3u8' | 'mpd';
type PlaylistRequest = { resource: EmbeddedBrowserCapturedResource };
export type PlaylistSelection<T> = {
  requests: readonly T[];
  visible: boolean;
  activeKey: string | null;
  onSelect: (key: string | null) => void;
  onRemove: (key: string) => void;
};
export type PlaylistRowControls = Pick<PlaylistSelection<PlaylistRequest>, 'onSelect' | 'onRemove'> & {
  playlistKey: string;
  label: string;
  expanded: boolean;
  detailId: string;
  detailOutlet: HTMLDivElement | null;
};

export function ManifestPlaylistRow({ playlistKey, expanded, detailId, detailOutlet, onSelect, onRemove, label,
  resource, format, target, state, progress, action, locked, live = false, children }: PlaylistRowControls & {
  resource: EmbeddedBrowserCapturedResource;
  format: PlaylistFormat;
  target?: HlsWorkspaceDestination;
  state: 'idle' | 'running' | 'error' | 'success';
  progress: { label: string; value?: number; max: number; count?: string };
  action: { label: string; danger?: boolean; busy: boolean; disabled: boolean; onClick: () => void };
  locked: boolean;
  live?: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const toggleDetail = () => onSelect(expanded ? null : playlistKey);
  const targetLabel = target ? t(target.kind === 'local' ? 'media.hls.destinationLocal' : 'media.hls.destinationInternal') : '—';
  const targetTitle = target?.path ? [targetLabel, target.path, target.storageProvider].filter(Boolean).join(' · ') : target && targetLabel;
  const removeLabel = t('media.capture.selectionList.remove', { name: label });
  return <>
    <tr className={expanded ? 'is-selected' : undefined} data-hls-key={format === 'm3u8' ? playlistKey : undefined}
      data-mpd-key={format === 'mpd' ? playlistKey : undefined}
      onClick={event => { if (!(event.target as Element).closest('button')) toggleDetail(); }}>
      <th scope="row">
        <button type="button" className="playlist-name" aria-expanded={expanded} aria-controls={detailId}
          aria-label={label} title={label} onClick={toggleDetail}>
          <span aria-hidden="true">{getFileNodeIcon(format, resource.name, { previewKind: 'video' })}</span>
          <span className="playlist-name-text">{label}</span>
          <IconChevronRightStroked className="playlist-chevron" aria-hidden="true" />
        </button>
      </th>
      <td className="playlist-progress-cell" data-state={state}>
        <div className="playlist-progress-line">
          <span className="playlist-status" title={progress.label}>{progress.label}</span>
          {progress.count && <span className="playlist-count">{progress.count}</span>}
        </div>
        <progress aria-label={label} aria-valuetext={[progress.label, progress.count].filter(Boolean).join(' · ')}
          max={progress.max} value={progress.value} />
      </td>
      <td className="playlist-destination-cell" title={targetTitle}>{targetLabel}</td>
      <td className="playlist-action-cell">
        <div className="playlist-actions" data-live={live}>
          <Button size="small" type={action.danger ? 'danger' : 'primary'} theme="light" title={action.label}
            disabled={action.disabled} loading={action.busy} onClick={action.onClick}>{action.label}</Button>
          <button type="button" className="playlist-remove" aria-label={removeLabel} title={removeLabel}
            disabled={locked} onClick={() => onRemove(playlistKey)}>
            <OutlineIcon name="trash" variant="rounded" inheritColor />
          </button>
        </div>
      </td>
    </tr>
    {expanded && detailOutlet && createPortal(children, detailOutlet)}
  </>;
}

function playlistLocation(resource: EmbeddedBrowserCapturedResource, format: PlaylistFormat) {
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
  const fileName = capturedName?.trim() || urlName || format.toUpperCase();
  return { host, directories, fileName };
}

function playlistRows<T extends PlaylistRequest>(requests: readonly T[], format: PlaylistFormat) {
  const locations = requests.map(request => playlistLocation(request.resource, format));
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
    return { request, key: playlistWorkspaceKey(request.resource), label: occurrence > 1 ? name + ' (' + occurrence + ')' : name };
  });
}

export function ManifestPlaylistTable<T extends PlaylistRequest>({ requests, activeKey, onSelect, onRemove, visible, format,
  renderRow }: PlaylistSelection<T> & {
  format: PlaylistFormat;
  renderRow: (request: T, controls: PlaylistRowControls) => ReactNode;
}) {
  const { t } = useI18n();
  const detailId = useId();
  const [detailOutlet, setDetailOutlet] = useState<HTMLDivElement | null>(null);
  const rows = useMemo(() => playlistRows(requests, format), [requests, format]);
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
          <Fragment key={key}>{renderRow(request, {
            playlistKey: key, label, expanded: activeKey === key, detailId, detailOutlet, onSelect, onRemove,
          })}</Fragment>)}</tbody>
      </table>
      {visible && <PlaylistFiller aria-hidden="true" data-first-row={requests.length % 2 === 0 ? 'plain' : 'stripe'} />}
    </PlaylistTablePanel>
    <div id={detailId} className="hls-playlist-detail-outlet" ref={setDetailOutlet} />
  </PlaylistWorkspace>;
}
