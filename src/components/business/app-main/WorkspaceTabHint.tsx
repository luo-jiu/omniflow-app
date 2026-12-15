import { useSyncExternalStore } from 'react';
import { useTabMemoryReading } from '@/features/workspace-tabs/use-workspace-tab-hint';
import { TabHint } from '@/features/workspace-tabs/TabHint';
import { getRendererPrivateBytes } from '@/service/workspace-tab-windows';
import { useI18n } from '@/shared/i18n/react';

const SAMPLE_TTL = 2_000;

// File, system and split tabs share a renderer. Coalesce reads across its rails.
let sample: { bytes: number; at: number } | undefined;
let pending: Promise<number | null> | undefined;
async function rendererBytes() {
  if (sample && performance.now() - sample.at < SAMPLE_TTL) return sample.bytes;
  pending ??= getRendererPrivateBytes().then(bytes => {
    if (bytes !== null) sample = { bytes, at: performance.now() };
    pending = undefined;
    return bytes;
  });
  return pending;
}

export interface ViewerMounts {
  isMounted: (id: string) => boolean;
  subscribeMounts: (listener: () => void) => () => void;
}

const noSubscription = () => () => {};

interface HintProps {
  anchor: HTMLElement;
  name: string;
  type?: string;
  id: string;
  tabId: string;
  viewerMounts?: ViewerMounts;
}

export function WorkspaceTabHint({ anchor, name, type, id, tabId, viewerMounts }: HintProps) {
  const { t } = useI18n();
  const unloaded = useSyncExternalStore(viewerMounts?.subscribeMounts ?? noSubscription,
    () => viewerMounts?.isMounted(tabId) === false);
  const size = useTabMemoryReading(tabId, rendererBytes);

  return <TabHint id={id} anchor={anchor} name={type ? name + ' · ' + type : name}>
    {unloaded && <div>{t('shell.workspace.viewerUnloaded')}</div>}
    {size !== undefined && <div>{size === null ? t('shell.workspace.unknownMemory')
      : t('shell.workspace.tabMemory', { size })}</div>}
  </TabHint>;
}
