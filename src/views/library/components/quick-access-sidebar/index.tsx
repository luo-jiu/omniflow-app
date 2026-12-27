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

const modes = ['all', 'favorites', 'recent'] as const;
export type QuickAccessMode = typeof modes[number];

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
      <SideMenuHeader>{t('shell.library.quickAccess')}</SideMenuHeader>
      <SideMenuList>
        {modes.map(item => (
          <SideMenuItem
            key={item}
            type="button"
            aria-pressed={mode === item}
            data-active={mode === item}
            onClick={() => onModeChange(item)}
          >
            {t(`shell.library.${item}`)}
          </SideMenuItem>
        ))}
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
        {footerContent ?? <span />}
      </SideMenuFooter>
    </SideMenu>
  );
};

export default QuickAccessSidebar;
