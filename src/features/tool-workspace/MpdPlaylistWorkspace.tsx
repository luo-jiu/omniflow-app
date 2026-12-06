import { useI18n } from '@/shared/i18n/react';
import type { MessageKey, Translate } from '@/shared/i18n';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type { EmbeddedBrowserCapturedResource } from '@/features/embedded-browser/resources/types';
import { ManifestPlaylistRow, ManifestPlaylistTable, type PlaylistRowControls, type PlaylistSelection } from './ManifestPlaylistTable';
import ToolWorkspaceMpd from './ToolWorkspaceMpd';
import { useMpdDownloadTask, type MpdTaskStatus } from './hooks/useMpdDownloadTask';
import { useToolActivity } from './retained-workspace-store';
import type { HlsWorkspaceDestination, ToolWorkspaceMediaMpdRequest } from './types';

type MpdRowOptions = {
  destination: HlsWorkspaceDestination;
  loadingDestination: boolean;
  createOutputTargetSnapshot: NonNullable<Parameters<typeof useMpdDownloadTask>[0]['createOutputTargetSnapshot']>;
  externalTools: EmbeddedBrowserExternalToolOption[];
  onExternalTool: (key: EmbeddedBrowserExternalToolOption['key'], resource: EmbeddedBrowserCapturedResource) => Promise<void>;
};

const stages: Record<NonNullable<MpdTaskStatus['stage']>, MessageKey> = {
  preparing: 'capture.downloads.preparing',
  downloading: 'capture.downloads.downloading',
  merging: 'capture.downloads.finalizing',
  saving: 'media.hls.saving',
};

function mpdProgress(status: MpdTaskStatus, t: Translate) {
  const total = status.totalSegments ?? 0;
  const done = Math.max(0, Math.min(total, status.completedSegments ?? 0));
  const count = total > 0 ? t('capture.downloads.progress', { done, total }) : undefined;
  if (status.state === 'idle') return { label: t('media.hls.notStarted'), max: 1, value: 0 };
  if (status.state === 'success') return { label: t('capture.downloads.completed'), max: 1, value: 1,
    count: done === total ? count : undefined };
  const failed = status.state === 'error';
  return { label: t(failed ? 'capture.downloads.failed' : stages[status.stage ?? 'preparing']),
    count, max: total || 1, value: total > 0 || failed ? done : undefined };
}

function MpdPlaylistRow({ request, controls, visible, destination, loadingDestination, createOutputTargetSnapshot,
  externalTools, onExternalTool }: MpdRowOptions & {
  request: ToolWorkspaceMediaMpdRequest; controls: PlaylistRowControls; visible: boolean;
}) {
  const { t } = useI18n();
  const task = useMpdDownloadTask({ mpdRequest: request, destination, createOutputTargetSnapshot, onPersistOutput: async () => undefined });
  const { mpdTaskStatus, savingMpd, handlers } = task;
  useToolActivity(true, mpdTaskStatus.state === 'success' && !savingMpd ? () => controls.onRemove(controls.playlistKey) : undefined);
  if (!visible) return null;
  const disabled = loadingDestination || savingMpd || request.plan.hasDrm || Boolean(request.plan.unsupportedReasons?.length)
    || !(task.selectedVideoRepresentation || task.selectedAudioRepresentation);
  const target = task.mpdTaskDestination ?? destination;
  return <ManifestPlaylistRow {...controls} resource={request.resource} format="mpd" target={target} state={mpdTaskStatus.state}
    progress={mpdProgress(mpdTaskStatus, t)} locked={savingMpd}
    action={{ label: t('common.save'), busy: savingMpd, disabled, onClick: handlers.onSaveMpd }}>
    <ToolWorkspaceMpd mpdRequest={request} mpdTaskStatus={mpdTaskStatus} savingMpd={savingMpd}
      audioRepresentationOptions={task.audioRepresentationOptions} videoRepresentationOptions={task.videoRepresentationOptions}
      selectedAudioRepresentationId={task.selectedAudioRepresentationId} selectedVideoRepresentationId={task.selectedVideoRepresentationId}
      onSetSelectedAudioRepresentationId={handlers.onSetSelectedAudioRepresentationId}
      onSetSelectedVideoRepresentationId={handlers.onSetSelectedVideoRepresentationId}
      externalToolOptions={externalTools} onDispatchExternalTool={key => onExternalTool(key, request.resource)} />
  </ManifestPlaylistRow>;
}

export default function MpdPlaylistWorkspace({ requests, visible, activeKey, onSelect, onRemove, ...options }:
  MpdRowOptions & PlaylistSelection<ToolWorkspaceMediaMpdRequest>) {
  return <ManifestPlaylistTable format="mpd" requests={requests} visible={visible} activeKey={activeKey}
    onSelect={onSelect} onRemove={onRemove} renderRow={(request, controls) =>
      <MpdPlaylistRow {...options} request={request} controls={controls} visible={visible} />} />;
}
