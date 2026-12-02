import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import {
  SideMenu,
  SideMenuHeader,
  SideMenuList,
  SideMenuItem,
  SideMenuFooter,
  SideMenuAction,
} from '../../style';

export type QuickAccessMode = 'all' | 'favorites' | 'recent';

interface QuickAccessSidebarProps {
  mode: QuickAccessMode;
  onModeChange: (mode: QuickAccessMode) => void;
  onOpenSettings: () => void;
  onOpenResourceMonitor?: () => void;
  onSidebarClick?: () => void;
  footerContent?: React.ReactNode;
}

const QuickAccessSidebar: React.FC<QuickAccessSidebarProps> = ({
  mode,
  onModeChange,
  onOpenSettings,
  onOpenResourceMonitor,
  onSidebarClick,
  footerContent,
}) => {
  const { t } = useI18n();
  return (
    <SideMenu onClick={onSidebarClick}>
      <SideMenuHeader>Quick Access</SideMenuHeader>
      <SideMenuList>
        <SideMenuItem
          data-active={mode === 'all'}
          onClick={() => onModeChange('all')}
        >
          {t('shell.library.all')}
        </SideMenuItem>
        <SideMenuItem
          data-active={mode === 'favorites'}
          onClick={() => onModeChange('favorites')}
        >
          {t('shell.library.favorites')}
        </SideMenuItem>
        <SideMenuItem
          data-active={mode === 'recent'}
          onClick={() => onModeChange('recent')}
        >
          {t('shell.library.recent')}
        </SideMenuItem>
      </SideMenuList>
      <SideMenuFooter>
        <div className="footer-action-group">
          {onOpenResourceMonitor ? (
            <SideMenuAction
              onClick={(event) => {
                event.stopPropagation();
                onOpenResourceMonitor();
              }}
              title={t('shell.system.resource-monitor.title')}
              aria-label={t('shell.system.resource-monitor.title')}
            >
              <OutlineIcon name="activity" />
            </SideMenuAction>
          ) : null}
          <SideMenuAction
            onClick={(event) => {
              event.stopPropagation();
              onOpenSettings();
            }}
            title={t('shell.system.settings.title')}
            aria-label={t('shell.system.settings.title')}
          >
            <OutlineIcon name="settings" />
          </SideMenuAction>
        </div>
        {footerContent ? (
          <SideMenuAction as="div" className="avatar-action">
            {footerContent}
          </SideMenuAction>
        ) : <span />}
      </SideMenuFooter>
    </SideMenu>
  );
};

export default QuickAccessSidebar;
