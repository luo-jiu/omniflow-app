import type { KeyboardEvent, ReactNode } from 'react';
import styled from 'styled-components';
import { SegmentedControl, TextSegmentButton } from './segmented-control';

const PageTab = styled(TextSegmentButton)`
  min-height: 30px;
  padding: 3px 12px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.3;
`;

const TabList = styled(SegmentedControl)`
  &[data-toolbar-tabs] {
    --segment-surface: var(--shell-panel, var(--app-workspace-base, var(--app-panel)));
    padding: 2px;
    user-select: none;

    > button {
      min-height: 28px;
      padding: 0 10px;
      font-size: 12px;
      white-space: nowrap;
    }
    .tab-icon { display: none; }

    @container workspace-toolbar (width < 440px) {
      > button { width: 28px; padding: 0; }
      .tab-label { display: none; }
      .tab-icon { display: grid; place-items: center; }
    }
  }
`;

type PageTabsProps<T extends string> = {
  label: string;
  panelId: string;
  items: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
  toolbarIcons?: Record<T, ReactNode>;
};

export function PageTabs<T extends string>({ label, panelId, items, value, onChange, toolbarIcons }: PageTabsProps<T>) {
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
  return <TabList role="tablist" aria-label={label} data-toolbar-tabs={toolbarIcons ? '' : undefined}>
    {items.map(([key, title], index) => (
      <PageTab key={key} id={`${panelId}-tab-${key}`} role="tab"
        title={toolbarIcons && title} aria-label={toolbarIcons && title}
        aria-selected={key === value} aria-controls={panelId} tabIndex={key === value ? 0 : -1}
        onClick={() => onChange(key)} onKeyDown={event => navigate(event, index)}>
        {toolbarIcons ? <>
          <span className="tab-label">{title}</span>
          <span className="tab-icon" aria-hidden="true">{toolbarIcons[key]}</span>
        </> : title}
      </PageTab>
    ))}
  </TabList>;
}
