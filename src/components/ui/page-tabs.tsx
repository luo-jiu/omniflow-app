import type { KeyboardEvent } from 'react';
import styled from 'styled-components';
import { SegmentedControl, TextSegmentButton } from './segmented-control';

const PageTab = styled(TextSegmentButton)`
  min-height: 30px;
  padding: 3px 12px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.3;
`;

type PageTabsProps<T extends string> = {
  label: string;
  panelId: string;
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
};

export function PageTabs<T extends string>({ label, panelId, items, value, onChange }: PageTabsProps<T>) {
  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case 'ArrowLeft': next = (index + items.length - 1) % items.length; break;
      case 'ArrowRight': next = (index + 1) % items.length; break;
      case 'Home': next = 0; break;
      case 'End': next = items.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const [target] = items[next];
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    onChange(target);
  }
  return <SegmentedControl role="tablist" aria-label={label}>
    {items.map(([key, title], index) => (
      <PageTab key={key} id={`${panelId}-tab-${key}`} role="tab"
        aria-selected={key === value} aria-controls={panelId} tabIndex={key === value ? 0 : -1}
        onClick={() => onChange(key)} onKeyDown={event => navigate(event, index)}>
        {title}
      </PageTab>
    ))}
  </SegmentedControl>;
}
