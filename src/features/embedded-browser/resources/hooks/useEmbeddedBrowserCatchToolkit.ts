import React from 'react';
import type { EmbeddedBrowserCatchToolkitState } from '../types';
import {
  clearEmbeddedBrowserCatchMediaCache,
  getEmbeddedBrowserCatchToolkitState,
  pickEmbeddedBrowserCatchMediaPlayer,
  restartEmbeddedBrowserCatchMediaCapture,
  updateEmbeddedBrowserCatchToolkitState,
} from '../services/embedded-browser-catch-toolkit.api';
import {
  mergeEmbeddedBrowserCapturedMseResources,
} from '../services/embedded-browser-resource.api';
import { localSaveDeliveryAdapter } from '../../workflows/local-save-delivery-adapter';

const EMPTY_TOOLKIT_STATE: EmbeddedBrowserCatchToolkitState = {
  audioResourceKey: '',
  audioSizeBytes: 0,
  autoSeekToBufferedEnd: false,
  muteWhileAutoSeeking: true,
  playerCandidateCount: 0,
  playerTargetStatus: 'idle',
  autoDownloadOnComplete: false,
  capturedMediaSizeBytes: 0,
  clearCacheOnComplete: false,
  currentFileName: '',
  diagnostics: {
    appendBufferCount: 0,
    frameUrl: '',
    hookErrors: 0,
    installedAt: 0,
    lastAppendAt: 0,
    lastError: '',
    mediaSourceAvailable: false,
    mediaSourceHooked: false,
    sourceBufferCount: 0,
  },
  isCaptureComplete: false,
  manualFileName: '',
  primaryResourceKey: '',
  regexWarning: '',
  regexRule: '',
  restartAlwaysFromBeginning: false,
  saveEveryGigabyte: false,
  selectorWarning: '',
  selectorRule: '',
  streamCount: 0,
  trimExtraMediaHeaders: false,
  videoResourceKey: '',
  videoSizeBytes: 0,
};

export function useEmbeddedBrowserCatchToolkit(tabId: string, active: boolean, hasTracks: boolean) {
  const [loading, setLoading] = React.useState(false);
  const [snapshot, setSnapshot] = React.useState<{ active: boolean; state: EmbeddedBrowserCatchToolkitState } | null>(null);
  const state = snapshot?.active === active ? snapshot.state : EMPTY_TOOLKIT_STATE;
  const mutations = React.useRef(0);
  const revision = React.useRef(0);

  const refresh = React.useCallback(async () => {
    const request = ++revision.current;
    const next = await getEmbeddedBrowserCatchToolkitState(tabId);
    if (request === revision.current) setSnapshot({ active, state: next ?? EMPTY_TOOLKIT_STATE });
  }, [tabId, active]);

  React.useEffect(() => {
    let reading = false;
    const poll = async () => {
      if (reading || mutations.current > 0) return;
      reading = true;
      try {
        await refresh();
      } catch {
        // Navigation may temporarily detach the guest. Keep the last known state until the next poll.
      } finally {
        reading = false;
      }
    };
    void poll();
    const timer = window.setInterval(poll, 1500);
    return () => window.clearInterval(timer);
  }, [refresh, hasTracks]);

  const perform = async <T,>(action: (tabId: string) => Promise<T>) => {
    mutations.current++;
    revision.current++;
    setLoading(true);
    try {
      return await action(tabId);
    } finally {
      mutations.current--;
      setLoading(mutations.current > 0);
    }
  };

  const updateState = (payload: Partial<EmbeddedBrowserCatchToolkitState>) => perform(async tabId => {
    const next = await updateEmbeddedBrowserCatchToolkitState(tabId, payload);
    if (!next) throw new Error();
    setSnapshot({ active, state: next });
    return next;
  });

  const performAndRefresh = <T,>(action: (tabId: string) => Promise<T>) => perform(async tabId => {
    const result = await action(tabId);
    // A delayed poll must not undo the state change or mask a completed export.
    await refresh().catch(() => undefined);
    return result;
  });

  return {
    clearCache: () => performAndRefresh(clearEmbeddedBrowserCatchMediaCache),
    loading,
    mergeCapturedMedia: (videoResourceId: string, audioResourceId: string) => performAndRefresh(
      tabId => mergeEmbeddedBrowserCapturedMseResources(tabId, { videoResourceId, audioResourceId })),
    pickPlayer: (picking: boolean) => performAndRefresh(tabId => pickEmbeddedBrowserCatchMediaPlayer(tabId, picking)),
    restartCapture: () => performAndRefresh(restartEmbeddedBrowserCatchMediaCapture),
    saveCapturedMedia: (resourceId: string) => performAndRefresh(tabId => localSaveDeliveryAdapter.run(tabId, { resourceId })),
    state,
    updateState,
  };
}
