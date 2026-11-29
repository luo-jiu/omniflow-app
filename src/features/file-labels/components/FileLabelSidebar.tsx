import { useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { DIRECTORY_SECTION_FONT_SIZE, DirectorySectionHeading } from '@/features/file-explorer/components/directory-tree/style';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';

const LabelSection = styled.section`
  margin-top: 4px;
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 4px 10px 7px;
`;

const LabelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

const LabelButton = styled.button`
  ${selectableItemStyles}
  ${focusVisibleStyles}
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 24px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--app-radius-small);
  color: var(--app-text);
  font: inherit;
  font-size: ${DIRECTORY_SECTION_FONT_SIZE};
  text-align: left;
  cursor: pointer;

  .label-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .label-icon {
    display: grid;
    flex: 0 0 16px;
    place-items: center;
  }
`;

function AllLabelsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" aria-hidden="true">
      <path d="M8.7 4.25a4.25 4.25 0 1 1 0 7.5" />
      <circle cx="6" cy="8" r="4.25" />
    </svg>
  );
}

export function FileLabelSidebar({ labels, activeLabelId, onSelect, onCreate, hasMore, onLoadMore }: {
  labels: readonly TagItem[];
  activeLabelId: number | null;
  onSelect: (label: TagItem) => void;
  onCreate: () => void;
  hasMore?: boolean;
  onLoadMore?: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const presets = labels.filter(label => label.presetKey);
  const custom = labels.filter(label => !label.presetKey);
  const activeCustom = custom.find(label => label.id === activeLabelId);
  const defaultCustom = activeCustom
    ? [activeCustom, ...custom.filter(label => label !== activeCustom).slice(0, 1)]
    : custom.slice(0, 2);
  const visibleLabels = [...presets, ...(showAll ? custom : defaultCustom)];

  const observeMore = showAll && Boolean(hasMore && onLoadMore);
  useEffect(() => {
    const sentinel = moreRef.current;
    if (!observeMore || !sentinel || !onLoadMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onLoadMore();
    }, { root: sentinel.closest('.tree-container'), rootMargin: '100px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [observeMore, onLoadMore]);

  const renderLabel = (label: TagItem) => (
    <LabelButton
      key={label.presetKey || label.id}
      type="button"
      title={label.name}
      aria-pressed={label.id === activeLabelId}
      data-selected={label.id === activeLabelId}
      onClick={() => onSelect(label)}
    >
      <span className="label-icon">
        <FileLabelSwatch color={label.color} presetKey={label.presetKey} />
      </span>
      <span className="label-name">{label.name}</span>
    </LabelButton>
  );

  return (
    <LabelSection aria-label="文件标签">
      <DirectorySectionHeading>标签</DirectorySectionHeading>
      <LabelList>
        {visibleLabels.map(renderLabel)}
        <LabelButton type="button" aria-expanded={showAll} onClick={() => setShowAll(value => !value)}>
          <span className="label-icon"><AllLabelsIcon /></span>
          <span className="label-name">所有标签…</span>
        </LabelButton>
        {showAll && (
          <LabelButton type="button" onClick={onCreate}>
            <span className="label-icon"><OutlineIcon name="plus" inheritColor /></span>
            新建标签
          </LabelButton>
        )}
      </LabelList>
      {observeMore && <div ref={moreRef} style={{ height: 1 }} aria-hidden="true" />}
    </LabelSection>
  );
}
