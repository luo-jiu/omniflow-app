import { useI18n } from '@/shared/i18n/react';
import { useState, type FC } from 'react';
import {
  systemWorkspaceMeta,
  systemWorkspaceViews,
} from './registry';
import {
  SystemWorkspaceBody,
  SystemWorkspaceHeader,
  SystemWorkspaceRoot,
  SystemWorkspaceViewport,
} from './style';
import type {
  SettingsWorkspaceSection,
  SystemWorkspaceActionRoute,
  SystemWorkspaceView,
} from './types';

type SystemWorkspaceProps = {
  activeView: SystemWorkspaceView | null;
  libraryId: number;
  onClose: () => void;
  onOpenLegacyRoute: (route: SystemWorkspaceActionRoute) => void;
  onOpenView: (view: SystemWorkspaceView) => void;
};

const SystemWorkspace: FC<SystemWorkspaceProps> = ({
  activeView: activeViewProp,
  libraryId,
  onClose,
  onOpenLegacyRoute,
  onOpenView,
}) => {
  const { t } = useI18n();
  const [settingsSection, setSettingsSection] = useState<SettingsWorkspaceSection>('home');
  const activeView = activeViewProp ?? 'overview';
  const meta = systemWorkspaceMeta[activeView];
  const ViewComponent = systemWorkspaceViews[activeView];
  const frameClassKey = activeView === 'settings' && settingsSection !== 'home'
    ? 'settings-detail'
    : activeView;
  const isListView = activeView === 'uploads' || activeView === 'recycle-bin';

  return (
    <SystemWorkspaceRoot data-system-workspace="">
      <SystemWorkspaceViewport $listView={isListView} data-scroll-under-tabs={activeView === 'uploads' ? '' : undefined}
        className={frameClassKey === 'settings' || activeView === 'recycle-bin' ? 'full-page-viewport' : undefined}>
        <div className={`system-workspace-center-frame system-workspace-frame-${frameClassKey}`}>
          {!isListView && activeView !== 'settings' && activeView !== 'profile' && <SystemWorkspaceHeader>
            <div className="system-workspace-header-inner">
              <div className="system-workspace-title-group">
                <span className="system-workspace-icon">{meta.icon}</span>
                <div>
                  <div className="system-workspace-title">{t(meta.titleKey)}</div>
                  <div className="system-workspace-description">{t(meta.descriptionKey)}</div>
                </div>
              </div>
            </div>
          </SystemWorkspaceHeader>}
          <SystemWorkspaceBody $listView={isListView}>
            <ViewComponent
              currentView={activeView}
              libraryId={libraryId}
              onClose={onClose}
              onOpenLegacyRoute={onOpenLegacyRoute}
              onOpenView={onOpenView}
              onSettingsSectionChange={setSettingsSection}
              settingsSection={activeView === 'settings' ? settingsSection : 'home'}
            />
          </SystemWorkspaceBody>
        </div>
      </SystemWorkspaceViewport>
    </SystemWorkspaceRoot>
  );
};

export default SystemWorkspace;
export type {
  SystemWorkspaceActionRoute,
  SystemWorkspaceReturnMode,
  SystemWorkspaceView,
  SettingsWorkspaceSection,
} from './types';
