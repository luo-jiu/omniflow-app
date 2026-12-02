import { useI18n } from '@/shared/i18n/react';
import type { FC } from 'react';
import { systemWorkspaceMeta } from '../../registry';
import {
  SystemWorkspaceCard,
  SystemWorkspaceGrid,
} from '../../style';
import type { SystemWorkspaceViewProps } from '../../types';

const overviewItems = [
  'settings',
  'resource-monitor',
  'profile',
  'uploads',
  'recycle-bin',
] as const;

const OverviewWorkspace: FC<SystemWorkspaceViewProps> = ({ onOpenView }) => {
  const { t } = useI18n();
  return (
  <SystemWorkspaceGrid>
    {overviewItems.map((view) => {
      const meta = systemWorkspaceMeta[view];
      return (
        <SystemWorkspaceCard
          key={view}
          type="button"
          onClick={() => onOpenView(view)}
        >
          <span className="system-card-icon">{meta.icon}</span>
          <span className="system-card-main">
            <span className="system-card-title">{t(meta.titleKey)}</span>
            <span className="system-card-description">{t(meta.descriptionKey)}</span>
          </span>
        </SystemWorkspaceCard>
      );
    })}
  </SystemWorkspaceGrid>
  );
};

export default OverviewWorkspace;
