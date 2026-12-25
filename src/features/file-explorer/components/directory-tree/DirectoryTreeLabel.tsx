import { Input, type Tree } from '@douyinfe/semi-ui';
import type { ComponentProps, MouseEvent, ReactNode, RefObject } from 'react';
import { ResourceLabel } from '@/components/business/resource-label';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import type { Node as RepositoryNode } from '../../hooks/use-repository-tree/types';
import type { useTreeDropTargets } from './drag/useTreeDropTargets';
import type { useDirectoryRename } from './hooks/useDirectoryRename';
import type { getTreeSelectionPositions } from './utils/tree-selection';

interface LabelOptions {
  edit: ReturnType<typeof useDirectoryRename>['edit'];
  renderBadges: (nodeId: number) => ReactNode;
  selectionPositions: ReturnType<typeof getTreeSelectionPositions>;
  viewedNodeId?: number | null;
  playbackMeterRef?: RefObject<SVGSVGElement>;
  dragOverKey: string | null;
  rowDragHandlers: ReturnType<typeof useTreeDropTargets>['rowDragHandlers'];
  openMenu: (event: MouseEvent, node: RepositoryNode, isFolder: boolean) => void;
}

// Semi 调用 renderLabel 时直接返回行元素。切换编辑状态复用原 div，保持输入框与播放指示器的挂载边界。
export function createDirectoryTreeLabel({
  edit, renderBadges, selectionPositions, viewedNodeId, playbackMeterRef, dragOverKey, rowDragHandlers, openMenu,
}: LabelOptions): NonNullable<ComponentProps<typeof Tree>['renderLabel']> {
  return (label, data) => {
    if (!data) return label;
    const node = data as RepositoryNode;
    const isFolder = String(node.type) === 'dir';
    const isArchiveFolder = isFolder && Number(node.archiveMode ?? 0) === 1;
    const fileName = !isFolder && typeof label === 'string' ? splitFileBaseNameAndExt(label) : null;
    const badges = renderBadges(Number(node.id));
    const handlers = rowDragHandlers(node, isFolder, isArchiveFolder);
    const row = {
      'data-node-key': String(node.key || ''),
      'data-file-label-node-id': node.id,
      'data-node-folder': isFolder ? 'true' : 'false',
    };

    if (edit.key === node.key) {
      const width = Math.min(Math.max(edit.name.length + 6, 24), 72);
      return (
        <div
          className="tree-node-label editing"
          {...row}
          data-tree-selection={selectionPositions.get(node.key)}
          onClick={event => event.stopPropagation()}
          onDoubleClick={event => event.stopPropagation()}
          style={{ display: 'inline-flex', alignItems: 'center', maxWidth: '100%' }}
        >
          <Input
            className="tree-node-rename-input"
            size="small"
            value={edit.name}
            onChange={edit.onChange}
            onBlur={() => edit.confirm(node)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
              if (event.key === 'Escape') edit.cancel();
            }}
            autoFocus
            style={{ width: `${width}ch`, maxWidth: '100%' }}
            inputStyle={{ height: 18, lineHeight: '18px', paddingTop: 0, paddingBottom: 0 }}
            onFocus={event => {
              const input = event.target as HTMLInputElement;
              const dot = node.isLeaf ? input.value.lastIndexOf('.') : -1;
              if (dot > 0) input.setSelectionRange(0, dot);
              else input.select();
              requestAnimationFrame(() => { input.scrollLeft = 0; });
            }}
          />
          {badges}
        </div>
      );
    }

    const isViewed = viewedNodeId != null && node.id === viewedNodeId;
    return (
      <div
        className={`tree-node-label ${dragOverKey === node.key ? 'drag-over' : ''}`}
        {...row}
        data-viewed-node={isViewed || undefined}
        data-tree-selection={selectionPositions.get(node.key)}
        {...handlers}
        onContextMenu={event => openMenu(event, node, isFolder)}
      >
        <ResourceLabel
          className={`tree-node-text ${isArchiveFolder ? 'tree-node-text-archive' : ''}`}
          $archived={isArchiveFolder}
        >
          <span className="tree-node-name">{fileName?.name ?? label}</span>
          {fileName?.ext && <span className="tree-node-suffix">.{fileName.ext}</span>}
        </ResourceLabel>
        {isViewed && (
          <svg ref={playbackMeterRef} className="tree-node-playback" aria-hidden="true">
            {[4, 7, 10, 7, 4].map((height, index) => (
              <rect key={index} x={index * 3} y={6 - height / 2} height={height} />
            ))}
          </svg>
        )}
        {badges}
      </div>
    );
  };
}
