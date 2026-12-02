import React from 'react';
import { Empty } from '@douyinfe/semi-ui';
import { useI18n } from '@/shared/i18n/react';

// 处理任务 tab：转码、归档等批量异步任务的统一入口。本期仅占位，等后续 executor 真正落地再接入。
const ProcessingTab: React.FC = () => {
  const { t } = useI18n();
  return (
    <div style={{ padding: '32px 16px' }}>
      <Empty
        description={
          <div style={{ color: 'var(--semi-color-text-2)', fontSize: 12, lineHeight: 1.6 }}>
            {t('transfer.processingEmpty')}<br />
            {t('transfer.processingDescription')}
          </div>
        }
      />
    </div>
  );
};

export default ProcessingTab;
