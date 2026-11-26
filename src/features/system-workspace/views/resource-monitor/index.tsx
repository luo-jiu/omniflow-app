import React from 'react';
import type { SystemWorkspaceViewProps } from '../../types';

const ResourceMonitorWorkspace = React.lazy(() => (
  import('@/features/resource-monitor/components/ResourceMonitorWorkspace')
));

const ResourceMonitorSystemWorkspace: React.FC<SystemWorkspaceViewProps> = (props) => (
  <React.Suspense fallback={null}>
    <ResourceMonitorWorkspace {...props} />
  </React.Suspense>
);

export default ResourceMonitorSystemWorkspace;
