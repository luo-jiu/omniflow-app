import { useI18n } from '@/shared/i18n/react';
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
  const { t } = useI18n();
  return <Controls>
    <WorkspaceToolbarSearch label={t('tags.results.filterName')} inputLabel={t(folder ? 'tags.results.searchFolder' : 'tags.results.searchTag')}
      value={filter} onChange={onFilter} focusRef={focusRef} />
    <ListGridSwitch label={t('tags.results.displayMode')} mode={mode} onChange={onMode} />
  </Controls>;
}
