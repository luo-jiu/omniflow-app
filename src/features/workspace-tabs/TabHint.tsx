import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';

const Hint = styled.div<{ $compact: boolean }>`
  position: fixed;
  z-index: 1000;
  pointer-events: none;
  max-width: min(${({ $compact }) => $compact ? 520 : 380}px, 100vw - 16px);
  box-sizing: border-box;
  padding: 8px 12px;
  border-radius: var(--app-radius-medium);
  border: 1px solid var(--app-border);
  background: var(--app-bg-popover);
  color: var(--app-text);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 18px;

  & > div { color: var(--app-text-secondary); }

  /* A native page can start immediately below the address bar. */
  ${({ $compact }) => $compact && `
    display: flex;
    gap: 12px;
    padding: 5px 10px;
    white-space: nowrap;
    & > span, & > div { overflow: hidden; text-overflow: ellipsis; }
    & > div { flex: 0 0 auto; max-width: 100%; }
    @media (max-width: 420px) {
      flex-direction: column;
      gap: 0;
      padding: 2px 8px;
      line-height: 15px;
    }
  `}
`;

interface TabHintProps {
  anchor: HTMLElement;
  id: string;
  name: string;
  compact?: boolean;
  children?: ReactNode;
}

export function TabHint({ anchor, name, compact = false, id, children }: TabHintProps) {
  const [position] = useState(() => {
    const { left, right, bottom } = anchor.getBoundingClientRect();
    const width = anchor.ownerDocument.documentElement.clientWidth;
    const limit = (compact ? 520 : 380) + 8;
    const rowBottom = compact ? anchor.closest('[data-workspace-tab-rail]')?.getBoundingClientRect().bottom : undefined;
    const top = (rowBottom ?? bottom) + (compact && width <= 420 ? 3 : 6);
    return left + limit <= width
      ? { left: Math.max(8, left), top }
      : { right: Math.max(8, Math.min(width - right, width - limit)), top };
  });
  return createPortal(
    <Hint id={id} role="tooltip" style={position} $compact={compact}>
      {compact ? <span>{name}</span> : name}
      {children}
    </Hint>,
    anchor.ownerDocument.body,
  );
}
