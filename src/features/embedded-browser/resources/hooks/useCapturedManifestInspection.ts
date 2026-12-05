import { useEffect, useMemo, useState } from 'react';
import type { CapturedManifestInspection } from '../model/embedded-browser-resource.presentation';
import { readCapturedHlsManifest, readCapturedMpdManifest } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';
import { scheduleVisibleCaptureRead } from './useVisibleCaptureRow';

type ManifestRead = {
  source: Pick<EmbeddedBrowserCapturedResource, 'id' | 'source' | 'tabId' | 'url'>;
  kind?: 'hls' | 'mpd';
  pending?: Promise<CapturedManifestInspection>;
  result?: CapturedManifestInspection;
};

export function useCapturedManifestInspection(
  { id, source, tabId, url }: EmbeddedBrowserCapturedResource,
  kind: 'hls' | 'mpd' | undefined, visible: boolean, inspectDetails: boolean,
) {
  const read = useMemo<ManifestRead>(() => ({ kind, source: { id, source, tabId, url } }), [id, source, tabId, url, kind]);
  const [inspection, setInspection] = useState<{ read: ManifestRead; result: CapturedManifestInspection }>();
  const shouldLoad = visible || inspectDetails;
  useEffect(() => {
    if (!read.kind || !shouldLoad) return;
    let current = true;
    let cancelWaiting: (() => void) | undefined;
    async function load() {
      read.pending ??= (read.kind === 'hls'
        ? readCapturedHlsManifest(read.source).then(manifest => ({ type: 'hls' as const, manifest }))
        : readCapturedMpdManifest(read.source).then(manifest => ({ type: 'mpd' as const, manifest })))
        .catch(() => ({ type: 'failed' as const }));
      const result = await read.pending;
      read.result = result;
      if (current) setInspection({ read, result });
    }
    if (inspectDetails) {
      const last = read.result;
      if (last?.type === 'failed' || (last?.type === 'hls' && !last.manifest.isMaster && last.manifest.isLive)
        || (last?.type === 'mpd' && last.manifest.isDynamic)) read.pending = undefined;
      void load();
    } else if (read.pending) {
      void load();
    } else {
      cancelWaiting = scheduleVisibleCaptureRead(load);
    }
    return () => { current = false; cancelWaiting?.(); };
  }, [shouldLoad, inspectDetails, read]);
  return inspection?.read === read ? inspection.result : undefined;
}
