import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { useI18n } from '@/shared/i18n/react';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react';
import { HlsResourceDetails } from './HlsResourceDetails';
import type {
  EmbeddedBrowserHlsDownloadPlan,
  EmbeddedBrowserHlsManifest,
} from '../../../../../electron/service/embedded-browser/contracts/hls';
import {
  describeEmbeddedBrowserHlsKeyVerificationResult,
  getEmbeddedBrowserHlsKeyVerificationTone,
  type EmbeddedBrowserHlsKeyVerificationResult,
} from '../model/embedded-browser-hls-key-verifier';
import type {
  EmbeddedBrowserMpdDownloadPlan,
  EmbeddedBrowserMpdManifest,
} from '../model/embedded-browser-mpd-manifest';
import {
  analyzeHlsResource,
  analyzeMpdResource,
  isHlsResource,
  isMpdResource,
  saveHlsResourceWithFfmpeg,
  saveMpdResourceWithFfmpeg,
  verifyHlsResourceKey,
} from '../services/embedded-browser-resource-panel-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

type HlsAnalysisState = {
  error?: string
  keyVerification?: EmbeddedBrowserHlsKeyVerificationResult
  keyVerificationLoading?: boolean
  loading: boolean
  manifest?: EmbeddedBrowserHlsManifest
  plan?: EmbeddedBrowserHlsDownloadPlan
  planText?: string
  saveLoading?: boolean
}

type MpdAnalysisState = {
  error?: string
  loading: boolean
  manifest?: EmbeddedBrowserMpdManifest
  plan?: EmbeddedBrowserMpdDownloadPlan
  planText?: string
  saveLoading?: boolean
}

export type HlsSidebarControls = {
  selection?: HlsMediaSelection
  onSelect: (selection: HlsMediaSelection) => void
  onSaveStart: () => () => void
}

type EmbeddedBrowserResourceManifestToolsProps = {
  hlsControls?: HlsSidebarControls
  expanded: boolean
  previewActive: boolean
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
  resource: EmbeddedBrowserCapturedResource
  resources: EmbeddedBrowserCapturedResource[]
}

const EmbeddedBrowserResourceManifestTools: React.FC<EmbeddedBrowserResourceManifestToolsProps> = ({
  expanded, previewActive, hlsControls,
  onOpenHlsDownloadWorkspace,
  onOpenMpdDownloadWorkspace,
  resource,
  resources,
}) => {
  const { t, locale } = useI18n();
  const { toast: Toast, writeText } = useBrowserWindowFeedback();
  const [hlsAnalysis, setHlsAnalysis] = React.useState<HlsAnalysisState>({ loading: false });
  const [mpdAnalysis, setMpdAnalysis] = React.useState<MpdAnalysisState>({ loading: false });
  const canAnalyzeHls = isHlsResource(resource);
  const canAnalyzeMpd = isMpdResource(resource);

  const [localSelection, setLocalSelection] = React.useState<HlsMediaSelection>({});
  const selection = hlsControls?.selection ?? localSelection;
  const setSelection = hlsControls?.onSelect ?? setLocalSelection;
  const pending = React.useRef<ReturnType<typeof analyzeHlsResource>>();
  const mounted = React.useRef(true);
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const handleAnalyzeHls = React.useCallback((openTools = false) => {
    if (hlsAnalysis.manifest && hlsAnalysis.plan) {
      if (openTools) onOpenHlsDownloadWorkspace?.(resource, hlsAnalysis.manifest, hlsAnalysis.plan, selection);
      return;
    }
    const promise = pending.current ?? analyzeHlsResource(resource);
    pending.current = promise;
    setHlsAnalysis(previous => ({ ...previous, error: undefined, loading: true }));
    void promise.then(result => {
      if (!mounted.current) return;
      setHlsAnalysis({ ...result, loading: false });
      if (openTools) onOpenHlsDownloadWorkspace?.(resource, result.manifest, result.plan, selection);
    }).catch(() => {
      if (mounted.current) setHlsAnalysis({ error: 'HLS_INVALID_PLAYLIST', loading: false });
    }).finally(() => { if (pending.current === promise) pending.current = undefined; });
  }, [resource, hlsAnalysis.manifest, hlsAnalysis.plan, onOpenHlsDownloadWorkspace, selection]);

  React.useEffect(() => {
    if (expanded && canAnalyzeHls && !hlsAnalysis.manifest && !hlsAnalysis.error && !pending.current
      && (!resource.method || resource.method.toUpperCase() === 'GET')) handleAnalyzeHls();
  }, [expanded, canAnalyzeHls, resource.method, hlsAnalysis.manifest, hlsAnalysis.error, handleAnalyzeHls]);

  const handleAnalyzeMpd = React.useCallback(() => {
    setMpdAnalysis((previous) => ({
      ...previous,
      error: undefined,
      loading: true,
    }));
    void analyzeMpdResource(resource)
      .then((result) => {
        setMpdAnalysis({
          loading: false,
          manifest: result.manifest,
          plan: result.plan,
          planText: result.planText,
        });

      })
      .catch((error: any) => {
        setMpdAnalysis({
          error: error?.message || 'UNKNOWN_ERROR',
          loading: false,
        });
        Toast.error(getTranslator(getCurrentAppLanguage())('capture.manifest.mpdAnalyzeFailed'));
      });
  }, [Toast, resource]);

  const handleVerifyHlsKey = React.useCallback(() => {
    if (!hlsAnalysis.manifest) {
      return;
    }
    setHlsAnalysis((previous) => ({
      ...previous,
      error: undefined,
      keyVerification: undefined,
      keyVerificationLoading: true,
    }));
    void verifyHlsResourceKey({
      manifest: hlsAnalysis.manifest,
      manifestResource: resource,
      resources,
    })
      .then((result) => {
        setHlsAnalysis((previous) => ({
          ...previous,
          keyVerification: result,
          keyVerificationLoading: false,
        }));
        if (result.mediaAlreadyReadable) {
          Toast.success(getTranslator(getCurrentAppLanguage())('capture.manifest.keyNotNeeded'));
          return;
        }
        if (result.ok && result.candidate) {
          Toast.success(getTranslator(getCurrentAppLanguage())('capture.manifest.keyVerified'));
          return;
        }
        if (getEmbeddedBrowserHlsKeyVerificationTone(result) === 'danger') {
          Toast.error(describeEmbeddedBrowserHlsKeyVerificationResult(result, getCurrentAppLanguage()));
          return;
        }
        Toast.warning(describeEmbeddedBrowserHlsKeyVerificationResult(result, getCurrentAppLanguage()));
      })
      .catch((error: any) => {
        setHlsAnalysis((previous) => ({
          ...previous,
          keyVerification: {
            error: error?.message,
            mediaAlreadyReadable: false,
            ok: false,
            reason: 'verify-failed',
          },
          keyVerificationLoading: false,
        }));
        Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.manifest.keyFailed'));
      });
  }, [Toast, hlsAnalysis.manifest, resource, resources]);

  const handleSaveHls = React.useCallback(() => {
    setHlsAnalysis((previous) => ({
      ...previous,
      saveLoading: true,
    }));
    const finish = hlsControls?.onSaveStart();
    void saveHlsResourceWithFfmpeg(resource, selection)
      .then((result) => {
        if (result.cancelled) {
          return;
        }
        Toast.success(getTranslator(getCurrentAppLanguage())('capture.manifest.savedHls'));
      })
      .catch((error: any) => {
        Toast.error(error?.message || getTranslator(getCurrentAppLanguage())('capture.manifest.saveHlsFailed'));
      })
      .finally(() => {
        finish?.();
        setHlsAnalysis((previous) => ({
          ...previous,
          saveLoading: false,
        }));
      });
  }, [Toast, hlsControls, resource, selection]);

  const handleSaveMpd = React.useCallback(() => {
    setMpdAnalysis((previous) => ({
      ...previous,
      saveLoading: true,
    }));
    void saveMpdResourceWithFfmpeg(resource)
      .then((result) => {
        if (result.cancelled) {
          return;
        }
        Toast.success(getTranslator(getCurrentAppLanguage())('capture.manifest.savedMpd'));
      })
      .catch((error: any) => {
        Toast.error((getCurrentAppLanguage() === 'zh-CN' && error?.message) || getTranslator(getCurrentAppLanguage())('capture.manifest.saveMpdFailed'));
      })
      .finally(() => {
        setMpdAnalysis((previous) => ({
          ...previous,
          saveLoading: false,
        }));
      });
  }, [Toast, resource]);

  if (!canAnalyzeHls && !canAnalyzeMpd) {
    return null;
  }

  return (
    <>
      {canAnalyzeHls && expanded && <HlsResourceDetails resource={resource} manifest={hlsAnalysis.manifest}
        active={previewActive} selection={selection} setSelection={setSelection} />}
      {hlsAnalysis.loading && expanded && <span role="status">{t('capture.manifest.analyzing')}</span>}
      {hlsAnalysis.manifest ? (
        <div className="resource-hls-analysis">
          <div>
            <strong>HLS：</strong>
            {hlsAnalysis.manifest.isMaster ? t('capture.manifest.master') : t('capture.manifest.media')}
            {!hlsAnalysis.manifest.isMaster && (
              <> · {t(hlsAnalysis.manifest.isLive ? 'capture.manifest.live' : 'capture.manifest.recorded')}</>
            )}
          </div>
          {hlsAnalysis.manifest.isMaster && <div>
            {t('capture.manifest.variantCount', { count: hlsAnalysis.manifest.variants.length })}
          </div>}
          {hlsAnalysis.keyVerification ? (
            <div>
              <strong>{t('capture.manifest.keyVerification')}</strong>
              {describeEmbeddedBrowserHlsKeyVerificationResult(hlsAnalysis.keyVerification, locale)}
              {(typeof hlsAnalysis.keyVerification.testedCandidateCount === 'number'
                || typeof hlsAnalysis.keyVerification.testedSegmentCount === 'number')
                ? t('capture.manifest.keyStats', { candidates: hlsAnalysis.keyVerification.testedCandidateCount ?? 0, segments: hlsAnalysis.keyVerification.testedSegmentCount ?? 0 })
                : ''}
            </div>
          ) : null}
        </div>
      ) : hlsAnalysis.error ? (
        <div className="resource-hls-analysis">
          {t('capture.preview.playlistError')}
        </div>
      ) : null}
      {mpdAnalysis.manifest ? (
        <div className="resource-hls-analysis">
          <div>
            <strong>MPD：</strong>
            {mpdAnalysis.manifest.hasDrm ? t('capture.manifest.drmOn') : t('capture.manifest.drmOff')}
            {' · '}
            representations {mpdAnalysis.manifest.representations.length}
            {' · '}
            {Math.round(mpdAnalysis.manifest.durationSeconds || 0)}s
          </div>
          <div>
            video {mpdAnalysis.manifest.representations.filter((item) => item.contentType === 'video').length}
            {' · '}
            audio {mpdAnalysis.manifest.representations.filter((item) => item.contentType === 'audio').length}
          </div>
          {mpdAnalysis.manifest.protections[0] ? (
            <code>{mpdAnalysis.manifest.protections[0].encryptionType}</code>
          ) : mpdAnalysis.manifest.representations[0]?.segments[0] ? (
            <code>{mpdAnalysis.manifest.representations[0].segments[0].url}</code>
          ) : mpdAnalysis.manifest.representations[0]?.initializationUrl ? (
            <code>{mpdAnalysis.manifest.representations[0].initializationUrl}</code>
          ) : null}
        </div>
      ) : mpdAnalysis.error ? (
        <div className="resource-hls-analysis">
          {t('capture.manifest.mpdAnalyzeFailed')}{locale === 'zh-CN' && mpdAnalysis.error !== 'UNKNOWN_ERROR' ? `：${mpdAnalysis.error}` : ''}
        </div>
      ) : null}
      <div className="resource-card-actions">
        {canAnalyzeHls ? (
          <>
            <button
              type="button"
              className="resource-card-btn primary"
              disabled={hlsAnalysis.loading}
              onClick={() => handleAnalyzeHls(Boolean(onOpenHlsDownloadWorkspace))}
            >
              {t(hlsAnalysis.loading ? 'capture.manifest.analyzing' : onOpenHlsDownloadWorkspace ? 'capture.manifest.openHls' : 'capture.manifest.analyzeHls')}
            </button>
            <button type="button" className="resource-card-btn" disabled={hlsAnalysis.saveLoading || !/^https?:/i.test(resource.url)} onClick={handleSaveHls}>
              {t(hlsAnalysis.saveLoading ? 'capture.manifest.saving' : 'capture.manifest.quickSave')}
            </button>
            {hlsAnalysis.planText ? (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  void writeText(hlsAnalysis.planText || '').then(() => {
                    Toast.success(t('capture.manifest.copiedPlan'));
                  }).catch(() => Toast.error(t('capture.manifest.copyFailed')));
                }}
              >
                {t('capture.manifest.copyPlan')}
              </button>
            ) : null}
            {hlsAnalysis.manifest?.keys.length ? (
              <button
                type="button"
                className="resource-card-btn"
                disabled={hlsAnalysis.keyVerificationLoading}
                onClick={handleVerifyHlsKey}
              >
                {hlsAnalysis.keyVerificationLoading ? t('capture.manifest.verifying') : t('capture.manifest.verify')}
              </button>
            ) : null}
          </>
        ) : null}
        {canAnalyzeMpd ? (
          <>
            <button
              type="button"
              className="resource-card-btn primary"
              disabled={mpdAnalysis.saveLoading}
              onClick={handleSaveMpd}
            >
              {mpdAnalysis.saveLoading ? t('capture.manifest.saving') : t('capture.manifest.saveMpd')}
            </button>
            <button
              type="button"
              className="resource-card-btn"
              disabled={mpdAnalysis.loading}
              onClick={handleAnalyzeMpd}
            >
              {mpdAnalysis.loading ? t('capture.manifest.analyzing') : t('capture.manifest.analyzeMpd')}
            </button>
            {mpdAnalysis.planText ? (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  void writeText(mpdAnalysis.planText || '').then(() => {
                    Toast.success(t('capture.manifest.copiedPlan'));
                  }).catch(() => Toast.error(t('capture.manifest.copyFailed')));
                }}
              >
                {t('capture.manifest.copyPlan')}
              </button>
            ) : null}
            {mpdAnalysis.plan && onOpenMpdDownloadWorkspace ? (
              <button
                type="button"
                className="resource-card-btn"
                onClick={() => {
                  onOpenMpdDownloadWorkspace(resource, mpdAnalysis.manifest!, mpdAnalysis.plan!);
                }}
              >
                {t('capture.manifest.openTools')}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
};

export default EmbeddedBrowserResourceManifestTools;
