import { useI18n } from '@/shared/i18n/react';
import type { KeyboardEvent, ReactNode } from 'react';
import { Spin } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { FileGridCaption } from '@/features/file-labels/components/FileGridCaption';
import { getFileLabelFolderArtwork } from '@/features/file-labels/components/FileLabelFolderArtwork';
import { fileIconGridStyles } from '@/features/file-labels/components/file-icon-grid.styles';
import { PreviewSlot, ResultCard } from '@/features/file-labels/components/file-label-results.styles';
import { getDirectoryBuiltInIcon } from '../../utils/file-node-icon';
import { canSelectNode, pickerNodeName, type LibraryNodePickerDisplayMode, type PickerBranch, type PickerNode } from './model';

const Grid = styled.div`
  ${fileIconGridStyles}
  --file-label-preview-size: 92px;
  --file-label-fallback-size: 46px;
  padding: 6px 3px;
`;

const Tile = styled(ResultCard)`
  &[aria-disabled='true'] > span {
    opacity: 0.5;
  }

  &[aria-disabled='true']:focus-visible {
    outline: 2px solid var(--app-focus-border);
    outline-offset: -2px;
  }
`;

interface PickerGridProps {
  branch: PickerBranch | null | undefined;
  rows: readonly { node: PickerNode; unavailable: boolean; fileIcon?: ReactNode }[];
  selectedIds: readonly string[];
  focusedId: number | null;
  displayMode: LibraryNodePickerDisplayMode;
  label: string;
  onFocusNode: (id: number) => void;
  onSelect: (node: PickerNode) => void;
  onOpenFolder: (node: PickerNode) => void;
  onRetry: () => void;
}

export function PickerGrid({ branch, rows, selectedIds, focusedId, displayMode, label, onFocusNode, onSelect, onOpenFolder, onRetry }: PickerGridProps) {
  const { t } = useI18n();
  if (!branch || branch.state === 'loading') {
    return <div className="picker-status" role="status"><Spin aria-label={t('files.picker.loading')} /></div>;
  }
  if (branch.state === 'error') {
    return (
      <div className="picker-status" role="alert">
        <span>{branch.message}</span>
        <ThemeButton onClick={onRetry}>{t('common.retry')}</ThemeButton>
      </div>
    );
  }
  if (rows.length === 0) {
    return <div className="picker-status" role="status">{displayMode === 'folders' ? t('files.picker.noFolders') : t('files.picker.empty')}</div>;
  }
  const selection = new Set(selectedIds);
  const tabStopId = rows.find(row => row.node.id === focusedId)?.node.id
    ?? rows.find(row => selection.has(String(row.node.id)))?.node.id
    ?? rows[0]?.node.id;

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const node = rows[index].node;
    let target = index;
    switch (event.key) {
      case 'Enter':
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        if (node.type === 'dir') onOpenFolder(node);
        else onSelect(node);
        return;
      case ' ':
        break;
      case 'Home': target = 0; break;
      case 'End': target = rows.length - 1; break;
      case 'ArrowLeft': target--; break;
      case 'ArrowRight': target++; break;
      case 'ArrowUp':
      case 'ArrowDown': {
        const grid = event.currentTarget.parentElement;
        if (!grid) return;
        const columns = getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length;
        target += event.key === 'ArrowDown' ? columns : -columns;
        break;
      }
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (rows[target]) onSelect(rows[target].node);
  }

  return (
    <Grid role="group" aria-label={label}>
      {rows.map(({ node, unavailable, fileIcon }, index) => {
        const name = pickerNodeName(node);
        const selected = selection.has(String(node.id));
        const folder = node.type === 'dir';
        const artwork = folder ? getFileLabelFolderArtwork(node.builtInType, node.archiveMode) : null;
        return (
          <Tile
            key={node.id}
            type="button"
            aria-label={name}
            aria-pressed={canSelectNode(node, displayMode) ? selected : undefined}
            aria-disabled={unavailable || undefined}
            title={unavailable ? t('files.picker.notDestination') : name}
            data-grid-select-key={canSelectNode(node, displayMode) ? node.id : undefined}
            data-picker-node-id={node.id}
            data-selected={selected}
            tabIndex={tabStopId === node.id ? 0 : -1}
            onFocus={() => onFocusNode(node.id)}
            onClick={() => onSelect(node)}
            onDoubleClick={folder ? () => onOpenFolder(node) : undefined}
            onKeyDown={event => handleKeyDown(event, index)}
          >
            <PreviewSlot aria-hidden="true">
              {artwork ?? (
                <span className="file-label-preview-icon">
                  {folder ? getDirectoryBuiltInIcon(node.builtInType, node.archiveMode) : fileIcon}
                </span>
              )}
            </PreviewSlot>
            <FileGridCaption title={name} />
          </Tile>
        );
      })}
    </Grid>
  );
}
