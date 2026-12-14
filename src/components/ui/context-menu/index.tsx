import React from 'react';
import { Divider, Popover } from '@douyinfe/semi-ui';
import MenuContent from '../menu-content';
import FileLabelMenuPalette, { type FileLabelMenuPaletteItem } from './file-label-menu-palette';
import { useI18n } from '@/shared/i18n/react';
import { getAppPopupContainer } from '@/utils/popup-container';
import {
  resolveOverlayPlacement,
  type ContextMenuPosition,
  type OverlayBoundaryRect,
} from './overlay';

export type { ContextMenuPosition, OverlayBoundaryRect } from './overlay';

interface BaseMenuItem {
  key: string;
}

export interface MenuItem extends BaseMenuItem {
  type?: 'item'; // 默认 item
  label: React.ReactNode;
  icon?: React.ReactNode;
  expandedIcon?: React.ReactNode;
  onClick?: (data?: any) => void;
  danger?: boolean;
  disabled?: boolean;
  render?: (content: React.ReactNode) => React.ReactNode;
  children?: ContextMenuItem[];
}

export interface MenuDivider extends BaseMenuItem {
  type: 'divider';
}

export interface MenuTitle extends BaseMenuItem {
  type: 'title';
  label: React.ReactNode;
}

export type ContextMenuItem =
  | MenuItem
  | MenuDivider
  | MenuTitle
  | FileLabelMenuPaletteItem;

interface ContextMenuProps {
  items: ContextMenuItem[];
  title?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  data?: any;
  style?: React.CSSProperties;
  className?: string;
  id?: string;
  onItemClick?: () => void;
  submenuPosition?: ContextMenuPosition | 'auto';
  submenuPreferredHorizontal?: 'left' | 'right';
  anchorSubmenus?: boolean;
  boundaryRect?: OverlayBoundaryRect | null;
  getPopupContainer?: () => HTMLElement;
}

const ContextMenuSubmenuItem: React.FC<{
  childrenItems: ContextMenuItem[];
  className?: string;
  content: (state: { expanded: boolean; triggerId: string; menuId: string }) => React.ReactNode;
  data?: any;
  onItemClick?: () => void;
  submenuPosition: ContextMenuPosition | 'auto';
  submenuPreferredHorizontal: 'left' | 'right';
  anchoredExpanded?: boolean;
  boundaryRect?: OverlayBoundaryRect | null;
  getPopupContainer?: () => HTMLElement;
}> = ({ childrenItems, className, content, data, onItemClick, submenuPosition, submenuPreferredHorizontal, anchoredExpanded, boundaryRect, getPopupContainer: getPopupContainerProp }) => {
  const triggerRef = React.useRef<HTMLDivElement | null>(null);
  const cancelPlacementFrame = React.useRef<(() => void) | null>(null);
  const triggerId = React.useId();
  const menuId = React.useId();
  const anchorSubmenus = anchoredExpanded !== undefined;
  const anchorName = anchorSubmenus ? `--submenu-${triggerId.replace(/[^\w-]/g, '')}` : undefined;
  const [hoverExpanded, setHoverExpanded] = React.useState(false);
  const [resolvedPosition, setResolvedPosition] = React.useState<ContextMenuPosition>(
    submenuPreferredHorizontal === 'left' ? 'leftTop' : 'rightTop',
  );

  const resolvePreferredPosition = React.useCallback(() => {
    const trigger = triggerRef.current;
    const host = trigger?.ownerDocument.defaultView;
    if (submenuPosition !== 'auto' || !trigger || !host) {
      return;
    }
    const nextPosition = resolveOverlayPlacement(trigger.getBoundingClientRect(), {
      preferredHorizontal: submenuPreferredHorizontal,
      preferredVertical: 'top',
      boundaryRect: boundaryRect ?? { left: 0, top: 0, right: host.innerWidth, bottom: host.innerHeight },
    });
    setResolvedPosition((currentPosition) => (
      currentPosition === nextPosition ? currentPosition : nextPosition
    ));
  }, [boundaryRect, submenuPosition, submenuPreferredHorizontal]);

  const scheduleResolvePreferredPosition = React.useCallback(() => {
    const host = triggerRef.current?.ownerDocument.defaultView;
    if (!host || cancelPlacementFrame.current) return;
    const frame = host.requestAnimationFrame(() => {
      cancelPlacementFrame.current = null;
      resolvePreferredPosition();
    });
    cancelPlacementFrame.current = () => host.cancelAnimationFrame(frame);
  }, [resolvePreferredPosition]);

  const handleVisibleChange = React.useCallback((visible: boolean) => {
    setHoverExpanded(visible);
    if (!visible) {
      return;
    }
    scheduleResolvePreferredPosition();
  }, [scheduleResolvePreferredPosition]);

  React.useEffect(() => () => {
    cancelPlacementFrame.current?.();
    cancelPlacementFrame.current = null;
  }, [resolvePreferredPosition]);

  const position = submenuPosition === 'auto' ? resolvedPosition : submenuPosition;
  return (
    <Popover
      trigger={anchorSubmenus ? 'custom' : 'hover'}
      visible={anchoredExpanded}
      showArrow={false}
      position={position}
      spacing={4}
      className={anchorName ? (position.startsWith('left') ? 'anchored-submenu opens-left' : 'anchored-submenu') : undefined}
      style={anchorName ? { positionAnchor: anchorName } as React.CSSProperties : undefined}
      motion={anchorName ? false : undefined}
      getPopupContainer={getPopupContainerProp ?? getAppPopupContainer}
      onVisibleChange={anchorSubmenus ? undefined : handleVisibleChange}
      content={
        <ContextMenu
          id={menuId}
          aria-labelledby={triggerId}
          items={childrenItems}
          data={data}
          className={className}
          onItemClick={onItemClick}
          submenuPosition={submenuPosition}
          submenuPreferredHorizontal={submenuPreferredHorizontal}
          anchorSubmenus={anchorSubmenus}
          boundaryRect={boundaryRect}
          getPopupContainer={getPopupContainerProp}
        />
      }
    >
      <div
        ref={triggerRef}
        style={anchorName ? { anchorName } as React.CSSProperties : undefined}
        onMouseEnter={scheduleResolvePreferredPosition}
        onMouseMove={scheduleResolvePreferredPosition}
      >
        {content({ expanded: anchoredExpanded ?? hoverExpanded, triggerId, menuId })}
      </div>
    </Popover>
  );
};

// A bookmark flyout can open above its row. Keep the path across gaps and
// diagonal movement until the pointer settles on a sibling at this level.
function useAnchoredSubmenu() {
  const [activeKey, setActiveKey] = React.useState<string | null>(null);
  const pending = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancel = React.useCallback(() => {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
  }, []);
  React.useEffect(() => cancel, [cancel]);

  const enter = (key: string | null) => {
    cancel();
    if (key === activeKey) return;
    if (!activeKey) {
      setActiveKey(key);
      return;
    }
    pending.current = setTimeout(() => {
      pending.current = null;
      setActiveKey(key);
    }, 200);
  };
  return { activeKey, enter, cancel };
}

/**
 * 通用右键菜单/下拉菜单组件
 * 支持标题、图标、分割线、危险状态、禁用状态、自定义包装
 */
export const ContextMenu: React.FC<ContextMenuProps> = ({
  items,
  title,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  data,
  style,
  className,
  id,
  onItemClick,
  submenuPosition = 'auto',
  submenuPreferredHorizontal = 'right',
  anchorSubmenus,
  boundaryRect = null,
  getPopupContainer: getPopupContainerProp,
}) => {
  const { t } = useI18n();
  const [colorPreview, setColorPreview] = React.useState<string>();
  const anchored = useAnchoredSubmenu();
  return (
    <MenuContent
      style={style}
      className={className}
      id={id}
      role="menu"
      aria-label={ariaLabelledBy ? undefined : ariaLabel ?? title ?? t('common.contextMenu')}
      aria-labelledby={ariaLabelledBy}
      aria-orientation="vertical"
      onContextMenuCapture={anchorSubmenus ? anchored.cancel : undefined}
    >
      {title && <div className="menu-title">{title}</div>}
      {items.map((item, index) => {
        if (item.type === 'file-label-palette') {
          return <FileLabelMenuPalette
            key={item.key}
            item={item}
            onPreview={setColorPreview}
            onItemClick={onItemClick}
          />;
        }

        if (item.type === 'divider') {
          return <div key={`divider-${index}`} role="separator"><Divider style={{ margin: '4px 0' }} /></div>;
        }

        if (item.type === 'title') {
          return (
            <div key={`title-${index}`} className="menu-title">
              {item.label}
            </div>
          );
        }

        const itemKey = item.key || `item-${index}`;
        const renderContent = (submenu?: { expanded: boolean; triggerId: string; menuId: string }) => {
          const content = (
            <div
              id={submenu?.triggerId}
              className={`menu-item ${item.children?.length ? 'has-submenu' : ''} ${item.danger ? 'danger' : ''} ${item.disabled ? 'disabled' : ''}`}
              role="menuitem"
              aria-disabled={item.disabled || undefined}
              aria-haspopup={item.children?.length ? 'menu' : undefined}
              aria-expanded={item.children?.length ? submenu?.expanded ?? false : undefined}
              aria-controls={submenu?.expanded ? submenu.menuId : undefined}
              onMouseEnter={anchorSubmenus ? () => anchored.enter(submenu ? itemKey : null) : undefined}
              onMouseLeave={anchorSubmenus ? anchored.cancel : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (item.disabled) return;
                if (item.render) return; // 如果有自定义 render，由 render 内部处理点击
                if (item.children?.length) return; // 二级菜单由 hover 交互处理
                item.onClick?.(data);
                onItemClick?.(); // 点击后触发通知
              }}
            >
              {item.icon && <span className="menu-item-icon" aria-hidden="true">{submenu?.expanded ? item.expandedIcon ?? item.icon : item.icon}</span>}
              <span className="menu-item-label">{item.key === 'file-labels' && colorPreview ? colorPreview : item.label}</span>
              {item.children?.length ? (
                <svg className="menu-item-submenu-arrow" width="10" height="12" viewBox="0 0 10 12" fill="none" aria-hidden="true">
                  <path d="M3 2 L7 6 L3 10" stroke="currentColor" strokeWidth="1" />
                </svg>
              ) : null}
            </div>
          );
          return item.render ? item.render(content) : content;
        };

        if (item.children?.length && !item.disabled) {
          return (
            <ContextMenuSubmenuItem
              key={itemKey}
              childrenItems={item.children}
              data={data}
              className={className}
              onItemClick={onItemClick}
              submenuPosition={submenuPosition}
              submenuPreferredHorizontal={submenuPreferredHorizontal}
              anchoredExpanded={anchorSubmenus ? anchored.activeKey === itemKey : undefined}
              boundaryRect={boundaryRect}
              getPopupContainer={getPopupContainerProp}
              content={renderContent}
            />
          );
        }

        return <React.Fragment key={itemKey}>{renderContent()}</React.Fragment>;
      })}
    </MenuContent>
  );
};

export default ContextMenu;
