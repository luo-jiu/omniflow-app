import { useEffect } from 'react';
import { Popover } from '@douyinfe/semi-ui';
import ContextMenu from '@/components/ui/context-menu';
import { getAppPopupContainer } from '@/utils/popup-container';
import type { AsmrFileMenuFallback } from './use-asmr-file-menu';

export default function AsmrFileContextMenu({
  menu,
  onClose,
}: {
  menu: AsmrFileMenuFallback | null;
  onClose: () => void;
}) {
  const visible = menu !== null;
  useEffect(() => {
    if (!visible) return;

    // The cursor anchor isn't focused, so Escape may originate outside the popover.
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [onClose, visible]);

  if (!menu) return null;

  return (
    <Popover
      trigger="custom"
      visible
      onClickOutSide={onClose}
      position="bottomLeft"
      showArrow={false}
      spacing={4}
      getPopupContainer={getAppPopupContainer}
      content={<ContextMenu items={menu.items} className="directory-context-menu" aria-label="ASMR 列表操作" />}
    >
      <div aria-hidden="true" style={{ position: 'fixed', left: menu.x, top: menu.y, width: 1, height: 1, pointerEvents: 'none' }} />
    </Popover>
  );
}
