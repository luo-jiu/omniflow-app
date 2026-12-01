import type { MutableRefObject } from 'react';
import styled from 'styled-components';
import { ListGridSwitch, type ListGridMode } from '@/components/ui/list-grid-switch';
import { WorkspaceToolbarSearch } from '@/components/ui/workspace-toolbar-search';

const Controls = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 100%;
  -webkit-app-region: no-drag;
`;

type SearchControl = HTMLButtonElement | HTMLInputElement;
interface ToolbarProps {
  mode: ListGridMode;
  onMode: (mode: ListGridMode) => void;
  filter: string;
  onFilter: (value: string) => void;
  folder: boolean;
  focusRef: MutableRefObject<SearchControl | null>;
}

export function FileLabelToolbarControls({ mode, onMode, filter, onFilter, folder, focusRef }: ToolbarProps) {
  return <Controls>
    <WorkspaceToolbarSearch label="筛选名称" inputLabel={folder ? '在此目录中搜索' : '在此标签中搜索'}
      value={filter} onChange={onFilter} focusRef={focusRef} />
    <ListGridSwitch label="标签结果显示方式" mode={mode} onChange={onMode} />
  </Controls>;
}
