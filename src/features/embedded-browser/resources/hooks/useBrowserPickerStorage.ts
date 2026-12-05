import { useMemo } from 'react';
import { formatStorageProviderAlias } from '@/features/file-explorer/components/directory-tree/modals/storage-provider-display';
import { useStorageProviderDirectory } from '@/features/storage-config/use-storage-provider-directory';
import type { BrowserPickerStorage } from '@/shared/browser-library-picker';
import { useI18n } from '@/shared/i18n/react';

export function useBrowserPickerStorage(enabled: boolean, includeDirectory = false) {
  const { t } = useI18n();
  const { providers, state, preferred, defaultProvider, retry } = useStorageProviderDirectory(enabled);
  const storage = useMemo<BrowserPickerStorage | undefined>(() => enabled ? {
    state,
    preferred,
    ...(includeDirectory && { providers, defaultProvider }),
    options: providers.map(provider => {
      const parts = [formatStorageProviderAlias(provider, defaultProvider, t)];
      if (provider.bucket && provider.bucket !== provider.alias) parts.push(provider.bucket);
      if (provider.healthStatus !== 'unknown') parts.push(t(provider.healthStatus === 'ok' ? 'upload.confirm.available' : 'upload.confirm.unavailable'));
      return { value: provider.alias, label: parts.join(' · ') };
    }),
  } : undefined, [defaultProvider, enabled, includeDirectory, preferred, providers, state, t]);
  return { storage, retry };
}
