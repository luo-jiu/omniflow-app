import { subscribeEmbeddedBrowserHlsRetryReleased } from '@/features/embedded-browser/resources/services/embedded-browser-resource.api';

type OutputTarget = {
  cleanupOutputDirectory: () => Promise<void>;
  persistOutput: (path: string) => Promise<void>;
};

type LiveOutput = {
  resourceId: string;
  requestId: string;
  selectedVariantUrl: string;
  selectedAudioUrl: string;
  phase: 'starting' | 'recording' | 'stopping' | 'delivering' | 'export-error';
  error?: string;
};
type PendingOutput = OutputTarget & { tabId: string; retrying: boolean; live?: LiveOutput };
const targets = new Map<string, PendingOutput>();
const listeners = new Set<() => void>();
type LiveResult = { tabId: string; requestId: string; resourceId: string; state: 'idle' | 'success' | 'error'; outputPath?: string; error?: string };
const resultListeners = new Set<(result: LiveResult) => void>();
let unsubscribe: (() => void) | undefined;

function targetKey(tabId: string, requestId: string) {
  return JSON.stringify([tabId, requestId]);
}

export function subscribeHlsLiveResults(listener: (result: LiveResult) => void) {
  resultListeners.add(listener);
  return () => { resultListeners.delete(listener); };
}

export function subscribeHlsLiveOutputs(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function findHlsLiveOutput(tabId?: string, resourceId?: string) {
  for (const target of targets.values()) {
    if (target.live && target.tabId === tabId && target.live.resourceId === resourceId) return target.live;
  }
  return undefined;
}

export function setHlsLiveOutputPhase(tabId: string, requestId: string, phase: LiveOutput['phase'], error?: string) {
  const target = getHlsOutput(tabId, requestId);
  if (!target?.live) return;
  target.live = { ...target.live, phase, error };
  listeners.forEach(notify => notify());
}

export function rememberHlsOutput(tabId: string, requestId: string, output: OutputTarget, selection?: Pick<LiveOutput, 'resourceId' | 'selectedVariantUrl' | 'selectedAudioUrl'>) {
  unsubscribe ??= subscribeEmbeddedBrowserHlsRetryReleased(({ tabId, requestId }) => {
    if (getHlsOutput(tabId, requestId)?.live?.phase === 'delivering') return;
    const target = takeHlsOutput(tabId, requestId, { state: 'idle' });
    void target?.cleanupOutputDirectory().catch(() => undefined);
  });
  const live = selection ? { ...selection, requestId, phase: 'starting' as const } : undefined;
  targets.set(targetKey(tabId, requestId), { ...output, tabId, retrying: false, live });
  if (live) listeners.forEach(notify => notify());
}

export function getHlsOutput(tabId: string, requestId: string) {
  return targets.get(targetKey(tabId, requestId));
}

export function takeHlsOutput(tabId: string, requestId: string, result?: Pick<LiveResult, 'state' | 'outputPath' | 'error'>) {
  const target = getHlsOutput(tabId, requestId);
  if (target) {
    targets.delete(targetKey(tabId, requestId));
    if (!targets.size) {
      unsubscribe?.();
      unsubscribe = undefined;
    }
    if (target.live) {
      const resourceId = target.live.resourceId;
      if (result) resultListeners.forEach(notify => notify({ ...result, tabId, requestId, resourceId }));
      listeners.forEach(notify => notify());
    }
  }
  return target;
}
