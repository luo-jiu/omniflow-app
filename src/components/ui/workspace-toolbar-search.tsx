import { useLayoutEffect, useRef, useState, type MutableRefObject } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { WORKSPACE_TOOLBAR_BUTTON_SIZE, workspaceToolbarIconButtonStyles } from './workspace-toolbar-styles';

const SEARCH_TIMING = { duration: 180, easing: 'ease-in-out' };

const SearchSlot = styled.div`
  position: relative;
  flex: 0 1 auto;
  width: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  min-width: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  height: ${WORKSPACE_TOOLBAR_BUTTON_SIZE}px;
  border-radius: var(--app-radius-large);
  -webkit-app-region: no-drag;

  &:has(> button:focus-visible) {
    box-shadow: inset 0 0 0 2px var(--form-focus, var(--app-focus-border));
  }

  &[data-expanded='true'] {
    width: 168px;
  }
`;

const SearchTrigger = styled.button`
  ${workspaceToolbarIconButtonStyles}
  position: absolute;
  inset-block-start: 0;
  inset-inline-end: 0;
  border: 0;
  border-radius: inherit;
  color: var(--app-text-secondary);

  &:focus-visible:not(:disabled):not([aria-disabled='true']) {
    outline: none;
  }

  &[aria-expanded='true'] {
    pointer-events: none;
  }
`;

const SearchField = styled.label`
  box-sizing: border-box;
  display: flex;
  align-items: center;
  height: 100%;
  padding-inline: 9px 26px;
  overflow: hidden;
  border-radius: inherit;
  background-color: var(--form-fill, var(--app-bg-input));
  box-shadow: inset 0 0 0 1px var(--form-edge, var(--app-border));
  cursor: text;
  transition: box-shadow ${SEARCH_TIMING.duration}ms ${SEARCH_TIMING.easing};

  &:focus-within { box-shadow: inset 0 0 0 1px var(--form-focus, var(--app-focus-border)); }

  [data-expanded='false'] > & {
    opacity: 0;
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }

  input {
    flex: 1;
    min-width: 0;
    padding: 0;
    border: 0;
    outline: none;
    color: var(--app-text);
    background: transparent;
    font: inherit;
    font-size: 12px;
  }
`;

type SearchControl = HTMLButtonElement | HTMLInputElement;

interface WorkspaceToolbarSearchProps {
  label: string;
  inputLabel?: string;
  value: string;
  onChange: (value: string) => void;
  clearOnEscape?: boolean;
  focusRef?: MutableRefObject<SearchControl | null>;
}

export function WorkspaceToolbarSearch({
  label, inputLabel = label, value, onChange, clearOnEscape, focusRef,
}: WorkspaceToolbarSearchProps) {
  const [editing, setEditing] = useState(false);
  const expanded = editing || value.length > 0;
  const searchSlot = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLLabelElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const previousFrame = useRef<{ width: number; opacity: string }>();
  const focusOnSwitch = useRef(false);

  function changeEditing(next: boolean) {
    const slot = searchSlot.current;
    const field = searchField.current;
    if (slot && field && expanded !== (next || value.length > 0)) {
      previousFrame.current = {
        width: slot.getBoundingClientRect().width,
        opacity: getComputedStyle(field).opacity,
      };
    }
    setEditing(next);
  }

  useLayoutEffect(() => {
    const slot = searchSlot.current;
    const field = searchField.current;
    const from = previousFrame.current;
    previousFrame.current = undefined;
    // Start from the painted frame and use the width allocated by flex in the new state.
    const animations = slot && field && from && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ? [
        slot.animate([{ width: `${from.width}px` }, { width: `${slot.getBoundingClientRect().width}px` }], SEARCH_TIMING),
        field.animate([{ opacity: from.opacity }, { opacity: expanded ? 1 : 0 }], SEARCH_TIMING),
      ]
      : [];
    const focusTarget = expanded ? searchInput.current : searchTrigger.current;
    if (focusRef) focusRef.current = focusTarget;
    if (focusOnSwitch.current) {
      focusOnSwitch.current = false;
      focusTarget?.focus({ preventScroll: true });
    }
    return () => {
      animations.forEach(animation => animation.cancel());
      if (focusRef) focusRef.current = null;
    };
  }, [expanded, focusRef]);

  return (
    <SearchSlot ref={searchSlot} data-expanded={expanded} role="search" aria-label={label}>
      <SearchField ref={searchField}>
        <input ref={searchInput} type="search" aria-label={inputLabel}
          aria-hidden={!expanded || undefined} tabIndex={expanded ? 0 : -1}
          placeholder={label} value={value} maxLength={512} onChange={event => onChange(event.target.value)}
          onFocus={() => setEditing(true)}
          onBlur={() => changeEditing(false)}
          onKeyDown={event => {
            if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            if (value) {
              if (clearOnEscape) onChange('');
              return;
            }
            focusOnSwitch.current = true;
            changeEditing(false);
          }} />
      </SearchField>
      <SearchTrigger ref={searchTrigger} type="button" title={expanded ? undefined : label} aria-label={label}
        aria-expanded={expanded} aria-hidden={expanded || undefined} tabIndex={expanded ? -1 : 0}
        onClick={() => { focusOnSwitch.current = true; changeEditing(true); }}>
        <OutlineIcon name="search" variant="rounded" inheritColor />
      </SearchTrigger>
    </SearchSlot>
  );
}
