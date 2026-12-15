import { useTabMemoryReading } from '@/features/workspace-tabs/use-workspace-tab-hint';
import { TabHint } from '@/features/workspace-tabs/TabHint';
import { useI18n } from '@/shared/i18n/react';
import { readPagePrivateBytes } from '../services/browser-memory';

interface BrowserTabHintProps {
  anchor: HTMLElement;
  id: string;
  tabId: string;
  name: string;
  discarded?: boolean;
  loading?: boolean;
}

export default function BrowserTabHint({ anchor, id, tabId, name, discarded, loading }: BrowserTabHintProps) {
  const { t } = useI18n();
  const size = useTabMemoryReading(tabId, discarded || loading ? null : readPagePrivateBytes);
  return <TabHint id={id} anchor={anchor} name={name} compact>
    {discarded ? <div>{t('browser.tab.sleeping')}</div> : !loading && size !== undefined && <div>
      {size === null ? t('shell.workspace.unknownMemory') : t('browser.tab.processMemory', { size })}
    </div>}
  </TabHint>;
}
