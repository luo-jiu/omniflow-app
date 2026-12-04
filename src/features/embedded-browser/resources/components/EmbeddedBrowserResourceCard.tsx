import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { isServiceWorkerTimingResource } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { Popover } from '@douyinfe/semi-ui';
import React from 'react';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import EmbeddedBrowserResourceManifestTools, { type HlsSidebarControls } from './EmbeddedBrowserResourceManifestTools';
import type { EmbeddedBrowserExternalToolOption } from '@/features/embedded-browser/external-tools/model/embedded-browser-external-tools';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from '../../../../../electron/service/embedded-browser/contracts/hls';
import type {
  EmbeddedBrowserMpdDownloadPlan,
  EmbeddedBrowserMpdManifest,
} from '../model/embedded-browser-mpd-manifest';
import {
  isMseCapturedResource,
  isPageContextManagedResource,
  isPreviewableResource,
} from '../model/embedded-browser-resource.presentation';
import {
  copyResourceCurl,
  copyResourceUrl,
  exportCapturedResource,
  formatBytes,
  formatCapturedAt,
  formatResourceOrigin,
  formatResourceTitle,
  openCapturedResource,
  openResourceUrl,
  previewResource,
  isHlsResource,
} from '../services/embedded-browser-resource-panel-actions';
import { isHttpResource } from '../services/embedded-browser-resource-request';
import { canSaveOriginalHlsManifest, saveOriginalHlsManifest } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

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
  hlsControls?: HlsSidebarControls
  externalToolOptions?: EmbeddedBrowserExternalToolOption[]
  expanded: boolean
  previewActive?: boolean
  onPreviewActiveChange?: (active: boolean) => void
  onDispatchExternalTool?: (
    toolKey: EmbeddedBrowserExternalToolOption['key'],
    resource: EmbeddedBrowserCapturedResource,
  ) => Promise<void>
  onOpenHlsDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserHlsManifest,
    plan: EmbeddedBrowserHlsDownloadPlan,
    selection?: HlsMediaSelection,
  ) => void
  onOpenMpdDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserMpdManifest,
    plan: EmbeddedBrowserMpdDownloadPlan,
  ) => void
  onToggleDetails: (resource: EmbeddedBrowserCapturedResource, expanded: boolean) => void
  onToggleSelection: (resource: EmbeddedBrowserCapturedResource) => void
  resource: EmbeddedBrowserCapturedResource
  resources: EmbeddedBrowserCapturedResource[]
  selected: boolean
}

const EmbeddedBrowserResourceCard: React.FC<EmbeddedBrowserResourceCardProps> = ({
  externalToolOptions = [],
  hlsControls,
  expanded,
  previewActive,
  onPreviewActiveChange,
  onDispatchExternalTool,
  onOpenHlsDownloadWorkspace,
  onOpenMpdDownloadWorkspace,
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
  const linkOnly = isServiceWorkerTimingResource(resource);
  const hls = isHlsResource(resource);
  const previewableHls = hls && !linkOnly && (!resource.method || resource.method.toUpperCase() === 'GET');
  const [ownPreview, setOwnPreview] = React.useState(false);
  const playing = previewActive ?? ownPreview;
  const setPreview = onPreviewActiveChange ?? setOwnPreview;
  const previewOwner = React.useRef({ previewActive, onPreviewActiveChange });
  previewOwner.current = { previewActive, onPreviewActiveChange };
  React.useEffect(() => () => {
    const owner = previewOwner.current;
    if (owner.previewActive) owner.onPreviewActiveChange?.(false);
  }, []);
  const canSendToExternalTools = !linkOnly && isHttpResource(resource) && externalToolOptions.length > 0 && Boolean(onDispatchExternalTool)

  const externalToolMenuItems = React.useMemo<ContextMenuItem[]>(() => (
    externalToolOptions.map((tool) => ({
      key: tool.key,
      label: tool.label,
      onClick: () => {
        if (!onDispatchExternalTool) {
          return
        }
        void onDispatchExternalTool(tool.key, resource).catch(() => {
          Toast.error(getTranslator(getCurrentAppLanguage())('capture.card.externalFailed'))
        })
      },
    }))
  ), [Toast, externalToolOptions, onDispatchExternalTool, resource])

  return (
    <div className={`resource-card ${selected ? 'is-selected' : ''}`}>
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
        <div className="resource-card-main">
          <div className="resource-card-title-row">
            <div className="resource-card-title" title={resource.url}>
              {title}
            </div>
            {!hls && Boolean(resource.contentLength) && <span className="resource-card-size">{formatBytes(resource.contentLength, locale)}</span>}
          </div>
          <div className="resource-card-meta">
            <span className="resource-chip">{resource.ext?.toUpperCase() || t(resourceLabels[resource.kind])}</span>
            {isMseCapturedResource(resource) && resource.mseComplete && <span>{t('capture.toolkit.complete')}</span>}
            <span className="resource-card-origin">{formatResourceOrigin(resource)}</span>
          </div>
        </div>
      </div>
      {linkOnly && <div className="resource-request-meta">
        {t('capture.card.workerLink')}
        <button type="button" className="resource-card-btn" onClick={() => void copyResourceUrl(resource.url, feedback)}>{t('capture.card.copyUrl')}</button>
      </div>}
      {previewableHls && <div className="resource-card-actions">
        <button type="button" className="resource-card-btn" aria-pressed={playing} onClick={() => {
          if (!playing) onToggleDetails(resource, true);
          setPreview(!playing);
        }}>{t(playing ? 'capture.preview.close' : 'capture.card.preview')}</button>
      </div>}
      {!linkOnly && !hls && isPreviewableResource(resource) && (
        <div className="resource-card-actions">
          <button type="button" className="resource-card-btn" onClick={() => {
            void previewResource(resource, feedback).catch(() => Toast.error(t('capture.card.previewFailed')));
          }}>{t('capture.card.preview')}</button>
          {isPageContextManagedResource(resource) && (
            <button type="button" className="resource-card-btn" onClick={() => {
              void exportCapturedResource(resource, feedback).catch(() => Toast.error(t('capture.card.exportFailed')));
            }}>{t('capture.card.export')}</button>
          )}
        </div>
      )}
      <details className="resource-card-details" open={expanded}
        onToggle={event => {
          const open = event.currentTarget.open;
          if (!open && playing) setPreview(false);
          onToggleDetails(resource, open);
        }}>
        <summary>{t('capture.card.details')}</summary>
        {!linkOnly && <EmbeddedBrowserResourceManifestTools
          hlsControls={hlsControls}
          expanded={expanded}
          previewActive={playing && expanded}
          onOpenHlsDownloadWorkspace={onOpenHlsDownloadWorkspace}
          onOpenMpdDownloadWorkspace={onOpenMpdDownloadWorkspace}
          resource={resource}
          resources={resources}
        />}
        {!hls && resource.mimeType && <div className="resource-request-meta">{t('capture.preview.mime')} · {resource.mimeType}</div>}
        <div className="resource-url">{resource.url}</div>
        <div className="resource-request-meta">
          {formatCapturedAt(resource.capturedAt, locale)} · {t(resourceLabels[resource.source])}
          {resource.statusCode ? ' · ' + t('capture.card.httpStatus', { code: String(resource.statusCode) }) : ''}
        </div>
        {resource.context?.headerNames.length ? (
          <div className="resource-request-meta">{t('capture.card.context', { headers: resource.context.headerNames.join(', ') })}</div>
        ) : null}
        <div className="resource-card-actions">
          {canSaveOriginalHlsManifest(resource) && (
            <button type="button" className="resource-card-btn" disabled={savingPlaylist} onClick={handleSaveOriginalPlaylist}>
              {t(savingPlaylist ? 'capture.manifest.saving' : 'capture.manifest.saveOriginal')}
            </button>
          )}
          {!linkOnly && (isPageContextManagedResource(resource) ? !isPreviewableResource(resource) && (
            <>
              <button type="button" className="resource-card-btn" onClick={() => {
                void openCapturedResource(resource, feedback).catch(() => Toast.error(t('capture.card.openFailed')));
              }}>{t('capture.card.openInPage')}</button>
              <button type="button" className="resource-card-btn" onClick={() => {
                void exportCapturedResource(resource, feedback).catch(() => Toast.error(t('capture.card.exportFailed')));
              }}>{t('capture.card.export')}</button>
            </>
          ) : (
            <>
              <button type="button" className="resource-card-btn" onClick={() => void copyResourceUrl(resource.url, feedback)}>
                {t('capture.card.copyUrl')}
              </button>
              <button type="button" className="resource-card-btn" onClick={() => void copyResourceCurl(resource, feedback)}>
                {t('capture.card.copyCurl')}
              </button>
              <button type="button" className="resource-card-btn" onClick={() => openResourceUrl(resource.url)}>
                {t('capture.card.open')}
              </button>
            </>
          ))}
          {canSendToExternalTools && (
            <Popover trigger="click" showArrow={false} position="bottomLeft"
              content={<ContextMenu items={externalToolMenuItems} className="directory-context-menu" />}>
              <button type="button" className="resource-card-btn">{t('capture.card.sendTo')}</button>
            </Popover>
          )}
        </div>
      </details>
    </div>
  );
};

export default EmbeddedBrowserResourceCard;
