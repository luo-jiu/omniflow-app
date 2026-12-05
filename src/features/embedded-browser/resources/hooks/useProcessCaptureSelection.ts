import { useLayoutEffect, useRef, useState } from 'react';
import type { HlsMediaSelection } from '../../../../../electron/service/embedded-browser/processing/hls-media-selection';
import { isServiceWorkerTimingResource } from '../../../../../electron/service/embedded-browser/contracts/captured-resource';
import { useBrowserWindowFeedback } from '../../browser-window-feedback';
import { useI18n } from '@/shared/i18n/react';
import type { MessageKey } from '@/shared/i18n';
import type { HlsWorkspaceSource } from '@/features/tool-workspace/types';
import { formatResourceTitle } from '../model/embedded-browser-resource-display';
import { analyzeHlsResource, analyzeMpdResource, isHlsResource, isMpdResource } from '../services/embedded-browser-resource-manifest-actions';
import type { EmbeddedBrowserCapturedResource } from '../types';

type MpdAnalysis = Awaited<ReturnType<typeof analyzeMpdResource>>;

export type CaptureProcessingActions = {
  onOpenHlsDownloadWorkspace?: (sources: HlsWorkspaceSource[]) => void;
  onOpenMpdDownloadWorkspace?: (
    resource: EmbeddedBrowserCapturedResource, manifest: MpdAnalysis['manifest'], plan: MpdAnalysis['plan'],
  ) => void;
  onOpenMediaProcessing?: (resources: EmbeddedBrowserCapturedResource[]) => void;
};

type ProcessingTarget = { route?: 'hls' | 'mpd' | 'media'; hint?: MessageKey };

function processingTarget(resources: EmbeddedBrowserCapturedResource[], actions: CaptureProcessingActions): ProcessingTarget {
  if (resources.some(isServiceWorkerTimingResource)) {
    return { hint: 'capture.card.workerLink' };
  }
  if (!resources.length) return {};
  if (resources.every(isHlsResource)) return { route: actions.onOpenHlsDownloadWorkspace && 'hls' };
  if (resources.length === 1 && isMpdResource(resources[0])) return { route: actions.onOpenMpdDownloadWorkspace && 'mpd' };
  if (resources.length > 1 && resources.some(item => item.kind === 'manifest')) {
    return { hint: resources.every(isMpdResource) ? 'capture.bulk.processSingleMpd' : 'capture.bulk.processManifestSelection' };
  }
  if (resources.every(item => item.kind === 'media')) return { route: actions.onOpenMediaProcessing && 'media' };
  return { hint: 'capture.bulk.processMediaSelection' };
}

export function useProcessCaptureSelection(
  selected: EmbeddedBrowserCapturedResource[], selections: ReadonlyMap<string, HlsMediaSelection>, owner: string,
  actions: CaptureProcessingActions,
) {
  const { t } = useI18n();
  const { toast } = useBrowserWindowFeedback();
  const operation = useRef<{ rowId?: string }>();
  const [pending, setPending] = useState<{ rowId?: string }>();
  const playlistSelectionKey = selected.some(item => item.kind === 'manifest')
    ? JSON.stringify(selected.map(item => [item.id, item.url, selections.get(item.id)])) : '';
  useLayoutEffect(() => {
    setPending(undefined);
    return () => { operation.current = undefined; };
  }, [owner]);
  useLayoutEffect(() => {
    if (operation.current && operation.current.rowId === undefined) {
      operation.current = undefined;
      setPending(undefined);
    }
  }, [playlistSelectionKey]);

  async function processResources(resources: EmbeddedBrowserCapturedResource[], rowId?: string) {
    const { route } = processingTarget(resources, actions);
    if (!route || operation.current) return;
    if (route === 'media') {
      actions.onOpenMediaProcessing?.(resources);
      return;
    }
    const request = { rowId };
    operation.current = request;
    setPending(request);
    try {
      if (route === 'hls') {
        const sources: HlsWorkspaceSource[] = [];
        const failed: EmbeddedBrowserCapturedResource[] = [];
        // Read a bounded number of playlists per tab and keep their visible order.
        const batchSize = 4;
        for (let start = 0; start < resources.length; start += batchSize) {
          const batch = resources.slice(start, start + batchSize);
          const results = await Promise.allSettled(batch.map(analyzeHlsResource));
          if (operation.current !== request) return;
          results.forEach((result, index) => {
            const resource = batch[index];
            if (result.status === 'fulfilled') sources.push({ resource, ...result.value, selection: selections.get(resource.id) });
            else failed.push(resource);
          });
        }
        if (failed.length) {
          const message = t('capture.bulk.hlsReadFailed', { count: failed.length, name: formatResourceTitle(failed[0]) });
          if (sources.length) toast.warning(message);
          else toast.error(message);
        }
        if (sources.length) actions.onOpenHlsDownloadWorkspace?.(sources);
      } else {
        const single = resources[0];
        const { manifest, plan } = await analyzeMpdResource(single);
        if (operation.current === request) actions.onOpenMpdDownloadWorkspace?.(single, manifest, plan);
      }
    } catch {
      if (operation.current === request) toast.error(t(route === 'hls' ? 'capture.manifest.hlsAnalyzeFailed' : 'capture.manifest.mpdAnalyzeFailed'));
    } finally {
      if (operation.current === request) {
        operation.current = undefined;
        setPending(undefined);
      }
    }
  }
  const { route, hint } = processingTarget(selected, actions);
  return {
    canProcess: Boolean(route) && !pending,
    processPending: Boolean(pending && pending.rowId === undefined),
    processHint: hint && t(hint),
    onProcessSelected: () => processResources(selected),
    canProcessResource: (resource: EmbeddedBrowserCapturedResource) => Boolean(processingTarget([resource], actions).route),
    onProcessResource: (resource: EmbeddedBrowserCapturedResource) => processResources([resource], resource.id),
    busy: Boolean(pending),
    pendingRowId: pending?.rowId,
  };
}
