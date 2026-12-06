import { getCapturedTrackRole, isServiceWorkerTimingResource } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import { getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import CapturedResourcePreview from './CapturedResourcePreview';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import EmbeddedBrowserResourceManifestTools, { type HlsSidebarControls } from './EmbeddedBrowserResourceManifestTools';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import {
  capturedVideoQuality,
  getCapturedPreviewKind,
  isMseCapturedResource,
  isPageContextManagedResource,
} from '../model/embedded-browser-resource.presentation';
import {
  copyResourceCurl,
  exportCapturedResource,
  formatBytes,
  formatCapturedAt,
  formatResourceOrigin,
  formatResourceTitle,
  openCapturedResource,
  isHlsResource,
  isMpdResource,
} from '../services/embedded-browser-resource-panel-actions';
import { isHttpResource } from '../services/embedded-browser-resource-request';
import { canSaveOriginalHlsManifest, saveOriginalHlsManifest } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { manifestMediaUrls } from '../model/resource-player-groups';
import { useCapturedManifestInspection } from '../hooks/useCapturedManifestInspection';
import { useVisibleCaptureRow, useVisibleCapturedVideoSize } from '../hooks/useVisibleCaptureRow';

const resourceLabels = {
  manifest: 'capture.card.label.manifest',
  media: 'capture.card.label.media',
  image: 'capture.card.label.image',
  subtitle: 'capture.card.label.subtitle',
  document: 'capture.card.label.document',
  key: 'capture.card.label.key',
  other: 'capture.card.label.other',
  network: 'capture.card.label.network',
  probe: 'capture.card.label.probe',
  audio: 'capture.card.label.audio',
  video: 'capture.card.label.video',
} as const;

type EmbeddedBrowserResourceCardProps = {
  onManifestLinks?: (id: string, urls: string[]) => void
  hlsControls?: HlsSidebarControls
  externalToolOptions?: EmbeddedBrowserExternalToolOption[]
  expanded: boolean
  listActive?: boolean
  previewActive?: boolean
  onDispatchExternalTool?: (
    toolKey: EmbeddedBrowserExternalToolOption['key'],
    resource: EmbeddedBrowserCapturedResource,
  ) => Promise<void>
  onSave?: () => void
  onProcess?: () => void
  processDisabled?: boolean
  processPending?: boolean
  onToggleDetails: (resource: EmbeddedBrowserCapturedResource, expanded: boolean) => void
  onToggleSelection: (resource: EmbeddedBrowserCapturedResource) => void
  resource: EmbeddedBrowserCapturedResource
  resources: EmbeddedBrowserCapturedResource[]
  selected: boolean
}

const ResourceCardContent: React.FC<EmbeddedBrowserResourceCardProps> = ({
  onManifestLinks,
  externalToolOptions = [],
  hlsControls,
  expanded,
  listActive = true,
  previewActive,
  onDispatchExternalTool,
  onSave,
  onProcess,
  processDisabled,
  processPending,
  onToggleDetails,
  onToggleSelection,
  resource,
  resources,
  selected,
}) => {
  const { t, locale } = useI18n();
  const feedback = useBrowserWindowFeedback();
  const { toast: Toast } = feedback;
  const [savingPlaylist, setSavingPlaylist] = React.useState(false);

  async function handleSaveOriginalPlaylist() {
    setSavingPlaylist(true);
    try {
      const result = await saveOriginalHlsManifest(resource);
      if (result.ok) Toast.success(t('capture.manifest.originalSaved'));
      else if (!result.cancelled) Toast.error(t('capture.manifest.originalSaveFailed'));
    } catch {
      Toast.error(t('capture.manifest.originalSaveFailed'));
    } finally {
      setSavingPlaylist(false);
    }
  }

  const title = !resource.name && isMseCapturedResource(resource)
    ? t(resource.streamType === 'audio' ? 'capture.card.audioTrack' : resource.streamType === 'video' ? 'capture.card.videoTrack' : 'capture.card.bufferedTrack')
    : formatResourceTitle(resource);
  const origin = formatResourceOrigin(resource);
  const linkOnly = isServiceWorkerTimingResource(resource);
  const hls = isHlsResource(resource);
  const manifestKind = hls ? 'hls' : isMpdResource(resource) ? 'mpd' : undefined;
  const readable = !linkOnly && (!resource.method || resource.method.toUpperCase() === 'GET');
  const showPreview = expanded && (previewActive ?? true) && readable;
  const previewKind = getCapturedPreviewKind(resource);
  const directVideo = getCapturedTrackRole(resource) === 'video' || (resource.kind === 'media' && previewKind === 'video');
  const networkVideo = readable && resource.source === 'network' && isHttpResource(resource) && (hls || directVideo);
  const { row, visible } = useVisibleCaptureRow(listActive && readable && Boolean(manifestKind || networkVideo));
  const analysis = useCapturedManifestInspection(resource, readable ? manifestKind : undefined, visible, listActive && showPreview);
  React.useEffect(() => {
    if (onManifestLinks && analysis && analysis.type !== 'failed') onManifestLinks(resource.id, manifestMediaUrls(analysis));
  }, [resource.id, analysis, onManifestLinks]);
  const [previewShortSide, setPreviewShortSide] = React.useState<number>();
  const knownQuality = React.useMemo(() => (manifestKind || directVideo || previewShortSide)
    ? capturedVideoQuality(resource, analysis, previewShortSide) : undefined,
  [manifestKind, directVideo, resource, analysis, previewShortSide]);
  const sampleShortSide = useVisibleCapturedVideoSize(resource.tabId, resource.id,
    visible && networkVideo && !knownQuality && (!hls || analysis?.type === 'hls'));
  const quality = knownQuality ?? (sampleShortSide ? sampleShortSide + 'p' : undefined);
  function rememberVideoSize(event: React.SyntheticEvent<HTMLDivElement>) {
    const video = event.target as HTMLVideoElement;
    if (video.tagName !== 'VIDEO' || !video.videoWidth || !video.videoHeight) return;
    setPreviewShortSide(Math.min(video.videoWidth, video.videoHeight));
  }
  const [hlsPreviewTarget, setHlsPreviewTarget] = React.useState<HTMLDivElement | null>(null);
  const detailActions: { value: string; label: string; run: () => void }[] = [];
  if (expanded && !linkOnly) {
    if (canSaveOriginalHlsManifest(resource)) {
      detailActions.push({ value: 'original-playlist', label: t('capture.manifest.saveOriginal'), run: handleSaveOriginalPlaylist });
    }
    if (isPageContextManagedResource(resource)) {
      if (!previewKind) detailActions.push({ value: 'open-in-page', label: t('capture.card.openInPage'), run: () => {
        void openCapturedResource(resource, feedback).catch(() => Toast.error(t('capture.card.openFailed')));
      } });
      detailActions.push({ value: 'export', label: t('capture.card.export'), run: () => {
        void exportCapturedResource(resource, feedback).catch(() => Toast.error(t('capture.card.exportFailed')));
      } });
    } else if (isHttpResource(resource)) {
      detailActions.push({ value: 'curl', label: t('capture.card.copyCurl'), run: () => { void copyResourceCurl(resource, feedback); } });
    }
    if (isHttpResource(resource) && onDispatchExternalTool) {
      for (const tool of externalToolOptions) {
        detailActions.push({ value: tool.key, label: t('capture.card.sendToNamed', { name: tool.label }), run: () => {
          void onDispatchExternalTool(tool.key, resource).catch(() => Toast.error(t('capture.card.externalFailed')));
        } });
      }
    }
  }
  const resourceDetails = (
    <>
      <div className="resource-card-detail-info">
        {!hls && resource.mimeType && <div className="resource-request-meta">{t('capture.preview.mime')} · {resource.mimeType}</div>}
        <div className="resource-request-meta">
          {formatCapturedAt(resource.capturedAt, locale)} · {t(resourceLabels[resource.source])}
          {resource.statusCode ? ' · ' + t('capture.card.httpStatus', { code: String(resource.statusCode) }) : ''}
        </div>
        {resource.context?.headerNames.length ? (
          <div className="resource-request-meta">{t('capture.card.context', { headers: resource.context.headerNames.join(', ') })}</div>
        ) : null}
        {linkOnly && <div className="resource-request-meta">{t('capture.card.workerLink')}</div>}
      </div>
      <div className="resource-url" dir="auto">{resource.url}</div>
      {showPreview && hls && <div className="resource-card-preview" ref={setHlsPreviewTarget} />}
      {showPreview && !hls && previewKind && <div className="resource-card-preview">
        <CapturedResourcePreview key={resource.id} resource={resource} kind={previewKind} title={title} />
      </div>}
    </>
  );

  function renderDetails(needsRecording = false, verificationControls?: React.ReactNode) {
    return <>
      {resourceDetails}
      {!linkOnly && (onSave || detailActions.length > 0 || verificationControls) && <div className="resource-card-actions">
        {onSave && <button type="button" className="resource-card-btn primary" onClick={onSave} disabled={needsRecording}
          title={needsRecording ? t('capture.hls.needsRecording') : undefined}>
          {t('capture.bulk.save')}
        </button>}
        {detailActions.map(action => (
          <button key={action.value} type="button" className="resource-card-btn" disabled={savingPlaylist} onClick={action.run}>
            {action.label}
          </button>
        ))}
        {verificationControls}
      </div>}
    </>;
  }

  return (
    <div ref={row} role="listitem" className={`resource-card ${selected ? 'is-selected' : ''}`}
      onLoadedMetadataCapture={rememberVideoSize} onLoadedDataCapture={rememberVideoSize}>
      <div className="resource-card-top">
        <label className="resource-card-check" title={t('capture.card.choose')}>
          <input
            type="checkbox"
            aria-label={t('capture.card.selectNamed', { name: title })}
            checked={selected}
            onChange={() => {
              onToggleSelection(resource);
            }}
          />
        </label>
        <span className="resource-card-file-icon" aria-hidden="true">
          {getFileNodeIcon(resource.ext, title, { mimeType: resource.mimeType, previewKind: getCapturedTrackRole(resource) })}
        </span>
        <div className="resource-card-title" title={resource.url}>{title}</div>
        {quality && <span className="resource-card-quality">{quality}</span>}
        {!hls && Boolean(resource.contentLength) && <span className="resource-card-size">{formatBytes(resource.contentLength, locale)}</span>}
      </div>
      <details className="resource-card-details" open={expanded}
        onToggle={event => {
          const open = event.currentTarget.open;
          if (open !== expanded) onToggleDetails(resource, open);
        }}>
        <DisclosureSummary>
          <span className="resource-chip">{resource.ext?.toUpperCase() || t(resourceLabels[resource.kind])}</span>
          {isMseCapturedResource(resource) && resource.mseComplete && <span>{t('capture.toolkit.complete')}</span>}
          <span className="resource-card-origin" title={origin}>{origin}</span>
          {onProcess && <button type="button" className="resource-card-process" disabled={processDisabled}
            aria-busy={processPending || undefined} aria-label={t('capture.card.processNamed', { name: title })}
            onClick={event => {
              event.preventDefault();
              onProcess();
            }}>{t(processPending ? 'capture.manifest.analyzing' : 'capture.card.process')}</button>}
          <span className="resource-card-details-label">{t('capture.card.details')}</span>
        </DisclosureSummary>
        {expanded && <div className="resource-card-detail-body">
          {!linkOnly && manifestKind ? (
            <EmbeddedBrowserResourceManifestTools
              analysis={analysis}
              hlsControls={hlsControls}
              inspect={showPreview}
              previewTarget={hlsPreviewTarget}
              resource={resource}
              resources={resources}
            >{renderDetails}</EmbeddedBrowserResourceManifestTools>
          ) : renderDetails()}
        </div>}
      </details>
    </div>
  );
};

export default function EmbeddedBrowserResourceCard(props: EmbeddedBrowserResourceCardProps) {
  const { tabId, id, source, url } = props.resource;
  return <ResourceCardContent key={JSON.stringify([tabId, id, source, url])} {...props} />;
}
