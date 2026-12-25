import type { RefObject } from 'react';
import { buildNodeFileName } from '../utils/tree-node';

const TREE_DRAG_PREVIEW_ATTR = 'data-omniflow-tree-drag-preview';

export function removeStaleTreeDragPreviews() {
  document
    .querySelectorAll<HTMLElement>(`[${TREE_DRAG_PREVIEW_ATTR}]`)
    .forEach(element => element.remove());
}

const cloneDragPreviewIcon = (nodeInstance: HTMLElement): HTMLElement | null => {
  const sourceIcon = nodeInstance.querySelector<HTMLElement>([
    '.semi-tree-option-icon img',
    '.semi-tree-option-icon .tree-file-type-icon',
    '.semi-tree-option-icon .tree-built-in-type-icon',
    '.tree-file-type-icon',
    '.tree-built-in-type-icon',
  ].join(', '));
  if (!sourceIcon) {
    return null;
  }

  const icon = sourceIcon.cloneNode(true) as HTMLElement;
  icon.removeAttribute('id');
  icon.removeAttribute('title');
  icon.setAttribute('aria-hidden', 'true');
  icon.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  icon.style.boxSizing = 'border-box';
  icon.style.display = 'block';
  icon.style.width = '15px';
  icon.style.height = '15px';
  icon.style.margin = '0';
  icon.style.padding = '0';
  icon.style.flex = '0 0 15px';
  icon.style.objectFit = 'contain';
  return icon;
};

const createDragPreview = (
  label: string,
  textColor: string,
  previewWidth: number,
  sourceNode?: HTMLElement,
): HTMLElement => {
  const preview = document.createElement('div');
  preview.setAttribute(TREE_DRAG_PREVIEW_ATTR, 'true');
  preview.setAttribute('aria-hidden', 'true');
  preview.style.boxSizing = 'border-box';
  preview.style.position = 'fixed';
  preview.style.top = '-10000px';
  preview.style.left = '-10000px';
  preview.style.zIndex = '-1';
  preview.style.maxWidth = `${previewWidth}px`;
  preview.style.display = 'inline-flex';
  preview.style.alignItems = 'center';
  preview.style.gap = '4px';
  preview.style.padding = '1px';
  preview.style.border = '0';
  preview.style.background = 'transparent';
  preview.style.boxShadow = 'none';
  preview.style.color = textColor;
  preview.style.fontSize = '13px';
  preview.style.fontWeight = '400';
  preview.style.lineHeight = '17px';
  preview.style.whiteSpace = 'nowrap';
  preview.style.pointerEvents = 'none';
  preview.style.setProperty('contain', 'layout style paint');

  const icon = sourceNode ? cloneDragPreviewIcon(sourceNode) : null;
  if (icon) {
    preview.appendChild(icon);
  }

  const text = document.createElement('span');
  text.textContent = label;
  text.style.display = 'block';
  text.style.minWidth = '0';
  text.style.overflow = 'hidden';
  text.style.textOverflow = 'ellipsis';
  text.style.whiteSpace = 'nowrap';
  preview.appendChild(text);
  return preview;
};

export function createTreeDragPreview(wrapperRef: RefObject<HTMLElement>, selectedNodeIds: readonly number[]) {
  return (nodeInstance: HTMLElement, nodeData: unknown): HTMLElement => {
    removeStaleTreeDragPreviews();
    try {
      const node = (nodeData || {}) as { id?: unknown; label?: unknown };
      const id = Number(node.id);
      const count = Number.isFinite(id) && selectedNodeIds.includes(id) ? selectedNodeIds.length : 1;
      const label = count > 1
        ? `${count} 项`
        : buildNodeFileName(node) || (typeof node.label === 'string' ? node.label : '') || '未命名节点';
      const containerWidth = wrapperRef.current?.parentElement?.clientWidth ?? 280;
      const previewWidth = Math.max(180, Math.min(360, Math.floor(containerWidth * 0.9)));
      const textColor = getComputedStyle(nodeInstance).color || '#1f2937';
      return createDragPreview(label, textColor, previewWidth, nodeInstance);
    } catch {
      return createDragPreview('移动节点', '#1f2937', 220);
    }
  };
}
