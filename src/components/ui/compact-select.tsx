import { Select } from '@douyinfe/semi-ui';
import type { SelectProps } from '@douyinfe/semi-ui/lib/es/select';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import { useWorkspaceViewerInput } from '@/contexts/viewer-input.context';
import { getDocumentPopupContainer } from '@/utils/popup-container';
import OutlineIcon from './outline-icon';
import { focusVisibleStyles, interactiveItemStyles, selectedItemStyles } from './theme-foundation-styles';
import { workspaceScrollbarStyles } from './workspace-scrollbar';

const dropdownClassName = 'app-compact-select-dropdown';
type CompactSelectProps = Omit<SelectProps, 'ref' | 'arrowIcon' | 'dropdownClassName' | 'spacing'>;

// Portaled menus share one set of rules per renderer. Detached tabs mirror the opener's styles.
export const CompactSelectPopupStyle = createGlobalStyle`
  /* The options panel paints the popup surface. Semi's positioning wrapper also paints one by default. */
  .semi-popover-wrapper:has(.${dropdownClassName}) {
    background: transparent;
    box-shadow: none;
  }

  /* Semi measures the renderer window. CSS anchors follow the trigger's detached document. */
  .semi-select-open[data-detached-select-corner] { anchor-name: --compact-select-owner; }
  .semi-portal-inner:has(.compact-select-owner-corner) {
    position: fixed;
    position-anchor: --compact-select-owner;
    inset: auto !important;
    transform: none !important;
    position-area: bottom span-right;
    justify-self: start;
    align-self: start;
    margin-block: 5px;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline, --compact-select-owner-viewport;
  }
  .semi-portal-inner:has(.compact-select-owner-bottomRight) { position-area: bottom span-left; justify-self: end; }
  .semi-portal-inner:has(.compact-select-owner-topRight) { position-area: top span-left; justify-self: end; align-self: end; }
  .semi-portal-inner:has(.compact-select-owner-topLeft) { position-area: top span-right; align-self: end; }
  @position-try --compact-select-owner-viewport {
    position-area: none;
    inset: 8px 8px auto auto;
  }

  .${dropdownClassName}.semi-select-option-list-wrapper {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    max-inline-size: min(32rem, calc(100vw - 32px));
    max-block-size: calc(100dvh - 32px);
    padding: 4px;
    border: 1px solid var(--form-edge, var(--app-border));
    border-radius: var(--app-radius-medium);
    background: var(--form-menu, var(--app-bg-popover));
    box-shadow: var(--app-shadow);
  }

  .${dropdownClassName} .semi-select-option-list {
    min-block-size: 0;
    ${workspaceScrollbarStyles}
  }

  .${dropdownClassName} .semi-select-option {
    min-height: 30px;
    padding: 4px 8px;
    border-radius: var(--app-radius-small);
    color: var(--app-text);
    font-size: 12px;
    line-height: 1.4;
    ${interactiveItemStyles}
  }

  .${dropdownClassName} .semi-select-option-focused {
    background-color: var(--app-hover-bg);
  }

  .${dropdownClassName} .semi-select-option-text {
    min-width: 0;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .${dropdownClassName} .semi-select-option-icon {
    flex-shrink: 0;
  }

  .${dropdownClassName} .compact-action-icon-option {
    box-sizing: border-box;
    min-height: 24px;
    padding: 2px 8px;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .${dropdownClassName} .compact-action-icon {
    display: inline-flex;
    flex: none;
    align-items: center;
  }

  .${dropdownClassName} .semi-select-option[aria-selected='true'] {
    ${selectedItemStyles}
  }

  .${dropdownClassName} .semi-select-option[aria-selected='true'].semi-select-option-focused {
    background-color: var(--app-control-selected-hover-bg);
  }
`;

function SelectTrigger({ detachedDocument, getPopupContainer, onDropdownVisibleChange, ...props }:
  CompactSelectProps & { detachedDocument: Document | null }) {
  const select = useRef<Select>(null);
  const [open, setOpen] = useState(false);
  const position = props.position ?? 'bottomLeft';
  const ownerCorner = detachedDocument && props.autoAdjustOverflow !== false && ['bottomLeft', 'bottomRight', 'topLeft', 'topRight'].includes(position);
  const getDetachedContainer = useCallback(() => {
    const owner = select.current?.triggerRef.current?.ownerDocument ?? detachedDocument ?? document;
    const container = getPopupContainer?.();
    return container?.ownerDocument === owner ? container : getDocumentPopupContainer(owner);
  }, [detachedDocument, getPopupContainer]);

  useEffect(() => {
    const instance = select.current;
    const owner = instance?.triggerRef.current?.ownerDocument;
    if (!open || !instance || !owner || owner === document) return;
    // Semi listens for outside presses in the renderer document. A detached tab has its own.
    const onMouseDown = (event: MouseEvent) => {
      const path = event.composedPath();
      const trigger = instance.triggerRef.current;
      const panel = instance.optionContainerEl.current;
      if ((trigger && path.includes(trigger)) || (panel && path.includes(panel))) return;
      instance.close();
    };
    owner.addEventListener('mousedown', onMouseDown);
    return () => owner.removeEventListener('mousedown', onMouseDown);
  }, [open, detachedDocument]);

  return (
    <Select
      ref={detachedDocument ? select : undefined}
      dropdownMargin={8}
      {...props}
      getPopupContainer={detachedDocument ? getDetachedContainer : getPopupContainer}
      onDropdownVisibleChange={visible => {
        if (detachedDocument) setOpen(visible);
        onDropdownVisibleChange?.(visible);
      }}
      arrowIcon={<OutlineIcon name="chevron-down" inheritColor />}
      data-detached-select-corner={ownerCorner ? position : undefined}
      dropdownClassName={ownerCorner ? `${dropdownClassName} compact-select-owner-corner compact-select-owner-${position}` : dropdownClassName}
      spacing={5}
    />
  );
}

const CompactSelectTrigger = styled(SelectTrigger)`
  && {
    width: 100%;
    height: 34px;
    overflow: hidden;
    border-color: var(--form-edge, var(--app-border));
    border-radius: var(--app-radius-medium);
    background: var(--form-fill, var(--app-fill-subtle));
    ${focusVisibleStyles}
  }

  &&.semi-select-disabled {
    background: var(--form-disabled, var(--app-fill-subtle));
  }

  &&:not(.semi-select-disabled):hover {
    background: var(--form-hover, var(--app-hover-bg));
    border-color: var(--form-edge-hover, var(--app-border));
  }

  &&:not(.semi-select-disabled):is(.semi-select-open, :focus-visible) {
    border-color: var(--form-focus, var(--app-focus-border));
  }

  .semi-select-selection {
    min-width: 0;
    height: 100%;
    align-items: center;
    margin-inline-start: 10px;
  }

  .semi-select-selection-text {
    min-width: 0;
    max-height: none;
    overflow: hidden;
  }

  .semi-select-arrow {
    width: 32px;
    color: var(--app-text-secondary);
  }

  &.semi-select-open .semi-select-arrow {
    transform: rotate(180deg);
  }
`;

export function CompactSelect(props: CompactSelectProps) {
  const { window: host, windowId } = useWorkspaceViewerInput();
  return <CompactSelectTrigger key={windowId} detachedDocument={host && host !== globalThis.window ? host.document : null} {...props} />;
}

/** Choose and run one command, keeping the action label available for the next use. */
export function CompactActionSelect<T extends string>({ label, options, onChoose, disabled, position }: {
  label: string;
  options: { label: string; value: T; icon?: ReactNode }[];
  onChoose: (value: T) => void;
  disabled?: boolean;
  position?: 'topRight' | 'bottomRight' | 'bottomLeft';
}) {
  const labelId = useId();
  return <CompactSelect value="" aria-labelledby={labelId} placeholder={<span id={labelId}>{label}</span>}
    disabled={disabled} position={position} optionList={options.map(option => option.icon ? {
      value: option.value,
      className: 'compact-action-icon-option',
      showTick: false,
      label: <><span className="compact-action-icon" aria-hidden="true">{option.icon}</span><span>{option.label}</span></>,
    } : option)}
    style={{ width: 'auto' }} dropdownMatchSelectWidth={false}
    onChange={value => {
      const option = options.find(item => item.value === value);
      if (option) onChoose(option.value);
    }} />;
}
