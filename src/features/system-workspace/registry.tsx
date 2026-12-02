import {
  IconApps,
  IconPulse,
  IconUser,
} from '@douyinfe/semi-icons';
import type { ComponentType } from 'react';
import type {
  SystemWorkspaceView,
  SystemWorkspaceViewMeta,
  SystemWorkspaceViewProps,
} from './types';
import OverviewWorkspace from './views/overview';
import SettingsWorkspace from './views/settings';
import UploadsWorkspace from './views/uploads';
import RecycleBinWorkspace from './views/recycle-bin';
import ProfileWorkspace from './views/profile';
import ResourceMonitorWorkspace from './views/resource-monitor';
import OutlineIcon from '@/components/ui/outline-icon';

export const systemWorkspaceMeta: Record<SystemWorkspaceView, SystemWorkspaceViewMeta> = {
  overview: {
    titleKey: 'shell.system.overview.title',
    descriptionKey: 'shell.system.overview.description',
    icon: <IconApps />,
  },
  settings: {
    titleKey: 'shell.system.settings.title',
    descriptionKey: 'shell.system.settings.description',
    icon: <OutlineIcon name="settings" variant="rounded" />,
  },
  uploads: {
    titleKey: 'shell.system.uploads.title',
    descriptionKey: 'shell.system.uploads.description',
    icon: <OutlineIcon name="upload" variant="rounded" />,
  },
  'recycle-bin': {
    titleKey: 'shell.system.recycle-bin.title',
    descriptionKey: 'shell.system.recycle-bin.description',
    icon: <OutlineIcon name="trash" variant="rounded" />,
  },
  profile: {
    titleKey: 'shell.system.profile.title',
    descriptionKey: 'shell.system.profile.description',
    icon: <IconUser />,
  },
  'resource-monitor': {
    titleKey: 'shell.system.resource-monitor.title',
    descriptionKey: 'shell.system.resource-monitor.description',
    icon: <IconPulse />,
  },
};

export const systemWorkspaceViews: Record<SystemWorkspaceView, ComponentType<SystemWorkspaceViewProps>> = {
  overview: OverviewWorkspace,
  settings: SettingsWorkspace,
  uploads: UploadsWorkspace,
  'recycle-bin': RecycleBinWorkspace,
  profile: ProfileWorkspace,
  'resource-monitor': ResourceMonitorWorkspace,
};
