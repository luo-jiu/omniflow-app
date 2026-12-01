import { Select } from '@douyinfe/semi-ui';
import type { SelectProps } from '@douyinfe/semi-ui/lib/es/select';
import styled, { createGlobalStyle } from 'styled-components';
import OutlineIcon from './outline-icon';
import { focusVisibleStyles, interactiveItemStyles, selectedItemStyles } from './theme-foundation-styles';
import { workspaceScrollbarStyles } from './workspace-scrollbar';

const dropdownClassName = 'app-compact-select-dropdown';
type CompactSelectProps = Omit<SelectProps, 'ref' | 'arrowIcon' | 'dropdownClassName' | 'spacing'>;

// Select's popup is portaled, so its styles use the dropdown class instead of a descendant selector.
const CompactSelectPopupStyle = createGlobalStyle`
  /* The options panel paints the popup surface. Semi's positioning wrapper also paints one by default. */
  .semi-popover-wrapper:has(.${dropdownClassName}) {
    background: transparent;
    box-shadow: none;
  }

  .${dropdownClassName}.semi-select-option-list-wrapper {
    box-sizing: border-box;
    padding: 4px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-bg-popover);
    box-shadow: var(--app-shadow);
  }

  .${dropdownClassName} .semi-select-option-list {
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

  .${dropdownClassName} .semi-select-option[aria-selected='true'] {
    ${selectedItemStyles}
  }

  .${dropdownClassName} .semi-select-option[aria-selected='true'].semi-select-option-focused {
    background-color: var(--app-control-selected-hover-bg);
  }
`;

function SelectTrigger(props: CompactSelectProps) {
  return (
    <Select
      {...props}
      arrowIcon={<OutlineIcon name="chevron-down" inheritColor />}
      dropdownClassName={dropdownClassName}
      spacing={5}
    />
  );
}

const CompactSelectTrigger = styled(SelectTrigger)`
  && {
    width: 100%;
    height: 34px;
    overflow: hidden;
    border-color: var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-fill-subtle);
    ${focusVisibleStyles}
  }

  &&:not(.semi-select-disabled):hover {
    background: var(--app-hover-bg);
  }

  &&.semi-select-open, &&:focus-visible {
    border-color: var(--app-focus-border);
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
  return (
    <>
      <CompactSelectPopupStyle />
      <CompactSelectTrigger {...props} />
    </>
  );
}
