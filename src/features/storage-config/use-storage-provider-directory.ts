import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { resourceMonitorProbeRuntime } from '@/features/resource-monitor/services/resource-monitor-runtime';
import { getStorageProviderProbeStatus, selectPreferredStorageProvider } from '@/features/resource-monitor/services/storage-provider-health';
import type { OverlayStorageProvider } from '@/service/overlay/types';
import { fetchProviders } from './services/storage-config.api';

type Directory = { providers: OverlayStorageProvider[]; defaultProvider: string };
const noSubscription = () => () => {};
const snapshot = () => resourceMonitorProbeRuntime.getState().snapshot;

export function useStorageProviderDirectory(enabled: boolean, scope?: object) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ scope?: object; attempt: number; directory: Directory | null } | null>(null);
  const probes = useSyncExternalStore(enabled ? resourceMonitorProbeRuntime.subscribe : noSubscription, snapshot, snapshot);

  useEffect(() => {
    if (!enabled) {
      setResult(null);
      return;
    }
    let active = true;
    resourceMonitorProbeRuntime.start();
    void fetchProviders().then(({ providers, defaultProvider }) => {
      if (!active) return;
      const options = providers.filter(provider => provider.alias.trim())
        .map(({ alias, bucket, label, type, endpoint, useSSL }) => ({ alias, bucket, label, type, endpoint, useSSL }));
      setResult({ scope, attempt, directory: { providers: options, defaultProvider } });
    }).catch(() => { if (active) setResult({ scope, attempt, directory: null }); });
    return () => { active = false; };
  }, [attempt, enabled, scope]);

  const latest = enabled && result?.scope === scope && result?.attempt === attempt ? result : null;
  const directory = latest?.directory;
  const providers = useMemo(() => (directory?.providers ?? []).map(provider => ({
    ...provider, healthStatus: getStorageProviderProbeStatus(probes, provider.alias),
  })), [directory, probes]);
  const defaultProvider = directory?.defaultProvider ?? '';
  const state = !latest ? 'loading' : directory ? 'ready' : 'failed';
  return {
    state, providers, defaultProvider, preferred: selectPreferredStorageProvider(providers, defaultProvider, probes),
    retry: () => setAttempt(value => value + 1),
  } as const;
}
