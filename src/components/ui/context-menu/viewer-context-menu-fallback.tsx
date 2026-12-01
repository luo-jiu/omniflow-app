import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { useEffect } from 'react';
import { Popover } from '@douyinfe/semi-ui';
import { getAppPopupContainer } from '@/utils/popup-container';
import ContextMenu from './index';
import MenuActionIcon from './menu-action-icon';
import type { ViewerMenuFallback } from './viewer-context-menu';

export default function ViewerContextMenu({ fallback, onClose, className, ariaLabel, getPopupContainer }: {
  fallback: ViewerMenuFallback | null;
  onClose: () => void;
  className?: string;
  ariaLabel?: string;
  getPopupContainer?: () => HTMLElement;
}) {
  const { window: inputWindow, windowId, focused } = useWorkspaceViewerInput();
  const popup = getPopupContainer ?? (windowId !== 'main' && inputWindow ? () => inputWindow.document.body : getAppPopupContainer);
  useEffect(() => {
    if (!fallback || !focused || !inputWindow) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    inputWindow.addEventListener('keydown', onKeyDown, true);
    return () => inputWindow.removeEventListener('keydown', onKeyDown, true);
  }, [fallback, focused, inputWindow, onClose]);

  if (!fallback) return null;
  const hasPalette = fallback.items.some(item => 'type' in item && item.type === 'file-label-palette');
  return (
    <Popover
      trigger="custom"
      visible
      onClickOutSide={onClose}
      position="bottomLeft"
      showArrow={false}
      spacing={4}
      getPopupContainer={popup}
      content={<ContextMenu getPopupContainer={popup} aria-label={ariaLabel} className={[className, hasPalette && 'directory-context-menu'].filter(Boolean).join(' ')} items={fallback.items.map(item => 'type' in item ? item : {
        ...item,
        icon: item.actionIcon && <MenuActionIcon name={item.actionIcon} />,
      })} />}
    >
      <span aria-hidden="true" style={{ position: 'fixed', left: fallback.x, top: fallback.y, width: 1, height: 1, pointerEvents: 'none' }} />
    </Popover>
  );
}
