import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ensureStorageProviderAvailable } from '@/features/resource-monitor/services/storage-provider-health';
import { useStorageProviderDirectory } from '@/features/storage-config/use-storage-provider-directory';
import { useI18n } from '@/shared/i18n/react';
import { API_CONFIG } from '@/config/api';
import {
  buildPickerSelection, readPickerRoot, resolvePickerStartPath, type LibraryNodePickerSelection,
} from '@/features/file-explorer/components/library-node-picker-modal/model';
import { useAuth } from '@/hooks/useAuth';
import { createAgentOwnerScope, serializeAgentOwnerScope } from '@/shared/agent/agent-owner-scope';

export type MediaSaveTargetType = 'local' | 'internal';

type Scope = { libraryId: number; storageKey: string | null };
type Destination = {
  scope: Scope;
  saveTargetType: MediaSaveTargetType;
  rememberedNodeId: number | null;
  rememberedProvider: string;
  internalDirectory: LibraryNodePickerSelection | null;
  restoreFailed: boolean;
};

function validId(id: number) {
  return Number.isSafeInteger(id) && id > 0;
}

function readDestination(scope: Scope): Destination {
  const initial: Destination = {
    scope, saveTargetType: 'local', rememberedNodeId: null, rememberedProvider: '', internalDirectory: null, restoreFailed: false,
  };
  if (scope.storageKey) {
    try {
      const mode = globalThis.localStorage.getItem(`${scope.storageKey}:mode`);
      const storedId = globalThis.localStorage.getItem(`${scope.storageKey}:directoryId`);
      const id = Number(storedId);
      initial.saveTargetType = mode === 'internal' ? mode : 'local';
      initial.rememberedNodeId = validId(id) && String(id) === storedId ? id : null;
      initial.rememberedProvider = globalThis.localStorage.getItem(`${scope.storageKey}:provider`)?.trim() || '';
    } catch {
      // Storage can be unavailable. The current tool can still hold a selection.
    }
  }
  return initial;
}

function remember(scope: Scope, field: 'mode' | 'directoryId' | 'provider', value: string) {
  if (!scope.storageKey) return;
  try {
    globalThis.localStorage.setItem(`${scope.storageKey}:${field}`, value);
  } catch {
    // Keep the current selection usable when device storage is unavailable.
  }
}

async function restoreDirectory(libraryId: number, nodeId: number, isCurrent: () => boolean) {
  const root = await readPickerRoot(libraryId);
  if (!isCurrent() || root.libraryId !== libraryId) return null;
  const path = await resolvePickerStartPath(root, nodeId, 'folders', isCurrent);
  const target = path[path.length - 1];
  // The picker falls back to root for deleted or inaccessible paths.
  if (!target || target.id !== nodeId || target.libraryId !== libraryId || target.type !== 'dir') return null;
  return buildPickerSelection(target, new Map(path.map(node => [node.id, node])));
}

export function useMediaSaveDestination(libraryId: number) {
  const { t } = useI18n();
  const { user } = useAuth();
  const userId = user?.id;
  const backend = API_CONFIG.BASE_URL;
  const scope = useMemo(() => {
    const owner = serializeAgentOwnerScope(createAgentOwnerScope(backend, userId));
    const storageKey = owner && validId(libraryId) ? `media-save-destination:v1:${owner}:${libraryId}` : null;
    return { libraryId, storageKey };
  }, [backend, libraryId, userId]);

  const [state, setState] = useState(() => readDestination(scope));
  let current = state;
  if (state.scope !== scope) {
    current = readDestination(scope);
    setState(current);
  }

  const activeScope = useRef<Scope | null>(null);
  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => { activeScope.current = null; };
  }, [scope]);

  const { saveTargetType, rememberedNodeId, internalDirectory, rememberedProvider } = current;
  const buckets = useStorageProviderDirectory(saveTargetType === 'internal', scope);
  const candidate = rememberedProvider || buckets.preferred;
  const storageProvider = buckets.providers.some(provider => provider.alias === candidate) ? candidate : '';
  const [probeFailure, setProbeFailure] = useState<{
    scope: typeof scope; alias: string; status: 'error' | 'unknown';
  } | null>(null);
  const bucketError = buckets.state === 'failed' ? t('capture.toolkit.storageLoadFailed')
    : buckets.state === 'ready' && !buckets.providers.length ? t('capture.toolkit.noStorage')
    : buckets.state === 'ready' && !storageProvider ? t('upload.confirm.selectProvider')
    : probeFailure?.scope === scope && probeFailure.alias === storageProvider
      ? t(probeFailure.status === 'error' ? 'files.create.bucketConnectionFailed' : 'files.create.bucketUnverified', { bucket: storageProvider })
      : undefined;

  const restoringDirectory = saveTargetType === 'internal' && rememberedNodeId !== null
    && !internalDirectory && !current.restoreFailed;

  useEffect(() => {
    if (!restoringDirectory || !rememberedNodeId) return;
    let cancelled = false;
    const isCurrent = () => !cancelled && activeScope.current === scope;
    void restoreDirectory(libraryId, rememberedNodeId, isCurrent).catch(() => null).then(selection => {
      if (!isCurrent()) return;
      setState(previous => {
        if (previous.scope !== scope || previous.rememberedNodeId !== rememberedNodeId
          || previous.internalDirectory || previous.saveTargetType !== 'internal') return previous;
        return { ...previous, internalDirectory: selection, restoreFailed: !selection };
      });
    });
    return () => { cancelled = true; };
  }, [libraryId, rememberedNodeId, restoringDirectory, scope]);

  const setSaveTargetType = useCallback((mode: MediaSaveTargetType) => {
    if (activeScope.current !== scope) return;
    remember(scope, 'mode', mode);
    setState(previous => previous.scope === scope ? { ...previous, saveTargetType: mode, restoreFailed: false } : previous);
  }, [scope]);

  const confirmDirectory = useCallback((selection: LibraryNodePickerSelection, provider?: string) => {
    const { node } = selection;
    if (activeScope.current !== scope || !validId(libraryId)
      || node.libraryId !== libraryId || node.type !== 'dir' || !validId(node.id)) return;
    if (provider !== undefined) {
      if (!buckets.providers.some(option => option.alias === provider)) return;
      remember(scope, 'provider', provider);
      setProbeFailure(null);
    }
    remember(scope, 'directoryId', String(node.id));
    setState(previous => previous.scope === scope
      ? { ...previous, internalDirectory: selection, rememberedNodeId: node.id, restoreFailed: false,
        rememberedProvider: provider ?? previous.rememberedProvider } : previous);
  }, [buckets.providers, libraryId, scope]);

  const selectProvider = useCallback((alias: string) => {
    if (activeScope.current !== scope || !buckets.providers.some(provider => provider.alias === alias)) return;
    setProbeFailure(null);
    remember(scope, 'provider', alias);
    setState(previous => previous.scope === scope ? { ...previous, rememberedProvider: alias } : previous);
  }, [buckets.providers, scope]);

  const isCurrentScope = useCallback(() => activeScope.current === scope, [scope]);
  const verifyStorageProvider = useCallback(async () => {
    if (!storageProvider) throw new Error(bucketError || t('upload.confirm.selectProvider'));
    const availability = await ensureStorageProviderAvailable(storageProvider, { forceRefresh: true });
    if (!isCurrentScope()) throw new Error(t('upload.confirm.targetChanged'));
    if (!availability.available) {
      const status = availability.status === 'error' ? 'error' : 'unknown';
      setProbeFailure({ scope, alias: storageProvider, status });
      throw new Error(t(status === 'error' ? 'files.create.bucketConnectionFailed' : 'files.create.bucketUnverified', { bucket: storageProvider }));
    }
    setProbeFailure(null);
    return storageProvider;
  }, [bucketError, isCurrentScope, scope, storageProvider, t]);

  return {
    saveTargetType, setSaveTargetType, internalDirectory, confirmDirectory, restoringDirectory, rememberedNodeId, isCurrentScope,
    storage: { ...buckets, value: storageProvider, onSelect: selectProvider, error: bucketError },
    verifyStorageProvider,
  };
}
