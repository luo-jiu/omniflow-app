import type { MutableRefObject } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { WorkspaceToolbarSearch } from '@/components/ui/workspace-toolbar-search';
import { WorkspaceViewModeButton, WorkspaceViewModeGroup } from '@/components/ui/workspace-view-mode-controls';

const Controls = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  -webkit-app-region: no-drag;
`;

type ViewMode = 'list' | 'grid';
type SearchControl = HTMLButtonElement | HTMLInputElement;
interface ToolbarProps {
  mode: ViewMode;
  onMode: (mode: ViewMode) => void;
  filter: string;
  onFilter: (value: string) => void;
  folder: boolean;
  focusRef: MutableRefObject<SearchControl | null>;
}

export function FileLabelToolbarControls({ mode, onMode, filter, onFilter, folder, focusRef }: ToolbarProps) {
  return <Controls>
    <WorkspaceToolbarSearch label="筛选名称" inputLabel={folder ? '在此目录中搜索' : '在此标签中搜索'}
      value={filter} onChange={onFilter} focusRef={focusRef} />
    <WorkspaceViewModeGroup role="group" aria-label="标签结果显示方式">
      <WorkspaceViewModeButton title="列表" aria-label="列表" aria-pressed={mode === 'list'} onClick={() => onMode('list')}>
        <OutlineIcon name="archive-list" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
      <WorkspaceViewModeButton title="紧凑网格" aria-label="紧凑网格" aria-pressed={mode === 'grid'} onClick={() => onMode('grid')}>
        <OutlineIcon name="archive-compact" variant="rounded" inheritColor />
      </WorkspaceViewModeButton>
    </WorkspaceViewModeGroup>
  </Controls>;
}
