import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { Popover } from '@douyinfe/semi-ui';
import React from 'react';
import ContextMenu, { type ContextMenuItem } from '@/components/ui/context-menu';
import EmbeddedBrowserResourceManifestTools from './EmbeddedBrowserResourceManifestTools';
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
} from '../services/embedded-browser-resource-panel-actions';
import { isHttpResource } from '../services/embedded-browser-resource-request';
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
  externalToolOptions?: EmbeddedBrowserExternalToolOption[]
  expanded: boolean
  onDispatchExternalTool?: (
    toolKey: EmbeddedBrowserExternalToolOption['key'],
    resource: EmbeddedBrowserCapturedResource,
  ) => Promise<void>
  onOpenHlsDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource,
    manifest: EmbeddedBrowserHlsManifest,
    plan: EmbeddedBrowserHlsDownloadPlan,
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
  expanded,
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
  const canSendToExternalTools = isHttpResource(resource) && externalToolOptions.length > 0 && Boolean(onDispatchExternalTool)

  const externalToolMenuItems = React.useMemo<ContextMenuItem[]>(() => (
    externalToolOptions.map((tool) => ({
      key: tool.key,
      label: tool.label,
      onClick: () => {
        if (!onDispatchExternalTool) {
          return
        }
        void onDispatchExternalTool(tool.key, resource).catch((error: any) => {
          Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.card.externalFailed'))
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
            checked={selected}
            onChange={() => {
              onToggleSelection(resource);
            }}
          />
        </label>
        <div className="resource-card-main">
          <div className="resource-card-title-row">
            <div className="resource-card-title" title={resource.url}>
              {formatResourceTitle(resource)}
            </div>
            <span className="resource-card-size">{resource.contentLength ? formatBytes(resource.contentLength, locale) : t('capture.card.unknownSize')}</span>
          </div>
          <div className="resource-card-meta">
            <span className="resource-chip">{t(resourceLabels[resource.kind])}</span>
            {resource.streamType ? <span className="resource-chip">{t(resourceLabels[resource.streamType])}</span> : null}
            {isMseCapturedResource(resource) ? <span className="resource-chip">{t('capture.card.playable')}</span> : null}
            <span className="resource-chip">{t(resourceLabels[resource.source])}</span>
            {resource.ext ? <span className="resource-chip">.{resource.ext}</span> : null}
            {resource.statusCode ? <span className="resource-chip">{resource.statusCode}</span> : null}
            <span className="resource-chip">{formatCapturedAt(resource.capturedAt, locale)}</span>
            <span className="resource-chip">{formatResourceOrigin(resource)}</span>
          </div>
        </div>
      </div>
      <details
        className="resource-card-details"
        open={expanded}
        onToggle={(event) => {
          onToggleDetails(resource, event.currentTarget.open);
        }}
      >
        <summary>{t('capture.card.details')}</summary>
        <div className="resource-url">{resource.url}</div>
        {resource.context?.headerNames.length ? (
          <div className="resource-request-meta">
            {t('capture.card.context', { headers: resource.context.headerNames.join(', ') })}
          </div>
        ) : null}
      </details>
      <div className="resource-card-actions">
        {isPreviewableResource(resource) ? (
          <>
            <button
              type="button"
              className="resource-card-btn"
              onClick={() => {
                void previewResource(resource, feedback).catch((error: any) => {
                  Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.card.previewFailed'));
                });
              }}
            >
              {t('capture.card.preview')}
            </button>
            {isPageContextManagedResource(resource) ? (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  void exportCapturedResource(resource, feedback).catch((error: any) => {
                    Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.card.exportFailed'));
                  });
                }}
              >
                {t('capture.card.export')}
              </button>
            ) : (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  void copyResourceCurl(resource, feedback);
                }}
              >
                {t('capture.card.copyCurl')}
              </button>
            )}
            {!isPageContextManagedResource(resource) ? (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  void copyResourceUrl(resource.url, feedback);
                }}
              >
                {t('capture.card.copyUrl')}
              </button>
            ) : null}
          </>
        ) : (
          <>
            {isPageContextManagedResource(resource) ? (
              <>
                <button
                  type="button"
                  className="resource-card-btn"
                  onClick={() => {
                    void openCapturedResource(resource, feedback).catch((error: any) => {
                      Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.card.openFailed'));
                    });
                  }}
                >
                  {t('capture.card.openInPage')}
                </button>
                <button
                  type="button"
                  className="resource-card-btn"
                  onClick={() => {
                    void exportCapturedResource(resource, feedback).catch((error: any) => {
                      Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.card.exportFailed'));
                    });
                  }}
                >
                  {t('capture.card.export')}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="resource-card-btn"
                  onClick={() => {
                    void copyResourceUrl(resource.url, feedback);
                  }}
                >
                  {t('capture.card.copyUrl')}
                </button>
                <button
                  type="button"
                  className="resource-card-btn"
                  onClick={() => {
                    void copyResourceCurl(resource, feedback);
                  }}
                >
                  {t('capture.card.copyCurl')}
                </button>
                <button
                  type="button"
                  className="resource-card-btn"
                  onClick={() => {
                    openResourceUrl(resource.url);
                  }}
                >
                  {t('capture.card.open')}
                </button>
              </>
            )}
          </>
        )}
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
            <button
              type="button"
              className="resource-card-btn"
            >
              {t('capture.card.sendTo')}
            </button>
          </Popover>
        ) : null}
      </div>
      <EmbeddedBrowserResourceManifestTools
        onOpenHlsDownloadWorkspace={onOpenHlsDownloadWorkspace}
        onOpenMpdDownloadWorkspace={onOpenMpdDownloadWorkspace}
        resource={resource}
        resources={resources}
      />
    </div>
  );
};

export default EmbeddedBrowserResourceCard;
