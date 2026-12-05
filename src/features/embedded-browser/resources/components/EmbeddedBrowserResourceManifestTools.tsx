import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import React from 'react';
import { useI18n } from '@/shared/i18n/react';
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import { HlsResourceDetails } from './HlsResourceDetails';
import { formatHlsDuration } from '../model/hls-duration';
import type { CapturedManifestInspection } from '../model/embedded-browser-resource.presentation';
import {
  describeEmbeddedBrowserHlsKeyVerificationResult,
  getEmbeddedBrowserHlsKeyVerificationTone,
  isAes128Segment,
  type EmbeddedBrowserHlsKeyVerificationResult,
} from '../model/embedded-browser-hls-key-verifier';
import {
  isHlsResource, verifyHlsResourceKey,
} from '../services/embedded-browser-resource-panel-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

export type HlsSidebarControls = {
  selection?: HlsMediaSelection;
  onSelect: (selection: HlsMediaSelection) => void;
};

type Props = {
  analysis?: CapturedManifestInspection;
  children: (saveUnavailable: boolean, verificationControls?: React.ReactNode) => React.ReactNode;
  hlsControls?: HlsSidebarControls;
  inspect: boolean;
  previewTarget: HTMLDivElement | null;
  resource: EmbeddedBrowserCapturedResource;
  resources: EmbeddedBrowserCapturedResource[];
};

export default function EmbeddedBrowserResourceManifestTools({
  analysis, children, inspect, previewTarget, hlsControls, resource, resources,
}: Props) {
  const { t, locale } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const [localSelection, setLocalSelection] = React.useState<HlsMediaSelection>({});
  const [keyVerification, setKeyVerification] = React.useState<EmbeddedBrowserHlsKeyVerificationResult>();
  const [verifying, setVerifying] = React.useState(false);
  const hls = isHlsResource(resource);

  const playlist = analysis?.type === 'hls' ? analysis.manifest : undefined;
  const mpd = analysis?.type === 'mpd' ? analysis.manifest : undefined;
  const canVerify = React.useMemo(() => playlist?.segments.some(isAes128Segment), [playlist]);

  async function verifyKey() {
    if (!playlist || verifying) return;
    setVerifying(true);
    setKeyVerification(undefined);
    try {
      const result = await verifyHlsResourceKey({ manifest: playlist, manifestResource: resource, resources });
      setKeyVerification(result);
      if (result.mediaAlreadyReadable) toast.success(t('capture.manifest.keyNotNeeded'));
      else if (result.ok && result.candidate) toast.success(t('capture.manifest.keyVerified'));
      else {
        const message = describeEmbeddedBrowserHlsKeyVerificationResult(result, locale);
        if (getEmbeddedBrowserHlsKeyVerificationTone(result) === 'danger') toast.error(message);
        else toast.warning(message);
      }
    } catch {
      toast.error(t('capture.manifest.keyFailed'));
    } finally {
      setVerifying(false);
    }
  }

  return <>
    {hls && <HlsResourceDetails resource={resource} manifest={playlist} inspect={inspect}
      previewTarget={previewTarget} selection={hlsControls?.selection ?? localSelection}
      setSelection={hlsControls?.onSelect ?? setLocalSelection} />}
    {inspect && !analysis && <small role="status">{t('capture.manifest.analyzing')}</small>}
    {analysis?.type === 'failed' && <span className="resource-request-meta" role="status">
      {t(hls ? 'capture.preview.playlistError' : 'capture.manifest.mpdAnalyzeFailed')}
    </span>}
    {mpd && <div className="resource-request-meta">
      {[
        t('capture.manifest.videoTrackCount', { count: mpd.representations.filter(item => item.contentType === 'video').length }),
        t('capture.manifest.audioTrackCount', { count: mpd.representations.filter(item => item.contentType === 'audio').length }),
        mpd.durationSeconds ? formatHlsDuration(mpd.durationSeconds) : undefined,
        t(mpd.hasDrm ? 'capture.manifest.drmOn' : 'capture.manifest.drmOff'),
      ].filter(Boolean).join(' · ')}
    </div>}
    {children(Boolean(playlist && !playlist.isMaster && playlist.isLive), canVerify && <>
      <button type="button" className="resource-card-btn" disabled={verifying} aria-busy={verifying} onClick={verifyKey}>
        {t(verifying ? 'capture.manifest.verifying' : 'capture.manifest.verify')}
      </button>
      {keyVerification && <span className="resource-request-meta resource-verification-result" role="status">
        {describeEmbeddedBrowserHlsKeyVerificationResult(keyVerification, locale)}
        {(keyVerification.testedCandidateCount !== undefined || keyVerification.testedSegmentCount !== undefined)
          && t('capture.manifest.keyStats', { candidates: keyVerification.testedCandidateCount ?? 0, segments: keyVerification.testedSegmentCount ?? 0 })}
      </span>}
    </>)}
  </>;
}
