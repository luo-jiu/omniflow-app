import { useEffect, useState } from 'react';
import { Button, Typography } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';
import { libraryAccessApi } from '@/service/library-access.api';
import { useI18n } from '@/shared/i18n/react';

export function LibraryCliSessionModal({ library, onClose }: {
  library: { id: number; name: string }; onClose: () => void;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<'loading' | 'active' | 'idle' | 'error'>('loading');
  const [ending, setEnding] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const command = `of lib session --library-id ${library.id}`;

  useEffect(() => {
    let revision = 0;
    async function readStatus() {
      const current = ++revision;
      try {
        const { active } = await libraryAccessApi.cliStatus(library.id);
        if (current === revision) setStatus(active ? 'active' : 'idle');
      } catch {
        if (current === revision) setStatus('error');
      }
    }
    const unsubscribe = libraryAccessApi.onCliChanged(id => {
      if (id === library.id) void readStatus();
    });
    void readStatus();
    return () => { revision++; unsubscribe?.(); };
  }, [library.id, refresh]);

  async function endSession() {
    setEnding(true);
    try {
      await libraryAccessApi.revokeCli(library.id);
      setRefresh(value => value + 1);
    } catch {
      setStatus('error');
    } finally {
      setEnding(false);
    }
  }

  const { Text } = Typography;
  return <CompactModal visible centered title={t('shell.library.cliAccess')} onCancel={onClose}
    footer={status === 'active'
      ? <Button type="danger" loading={ending} onClick={endSession}>{t('shell.library.cliEnd')}</Button>
      : status === 'error' ? <Button onClick={() => setRefresh(value => value + 1)}>{t('common.retry')}</Button> : null}>
    <div style={{ display: 'grid', gap: 8 }}>
      <Text strong style={{ overflowWrap: 'anywhere' }}>{library.name}</Text>
      {status === 'idle' && <>
        <Text>{t('shell.library.cliStart')}</Text>
        <Text code copyable={{ content: command }}>{command}</Text>
      </>}
      {status === 'active' && <Text>{t('shell.library.cliActive')}</Text>}
      {status === 'error' && <Text type="danger" role="alert">{t('shell.library.cliStatusFailed')}</Text>}
      {status === 'loading' && <Text type="secondary">{t('shell.library.cliChecking')}</Text>}
    </div>
  </CompactModal>;
}
