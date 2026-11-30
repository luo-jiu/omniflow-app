import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { DIRECTORY_SECTION_FONT_SIZE, DirectorySectionBody, DirectorySectionHeading } from '@/features/file-explorer/components/directory-tree/DirectorySection';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { useViewerContextMenu, ViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';

const LabelSection = styled.section`
  margin-top: 4px;
  min-width: 0;
  padding: 4px 10px 7px;

  > ${DirectorySectionBody} { margin-top: 2px; }
`;

const LabelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;

  &[hidden] { display: none; }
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

export function FileLabelSidebar({ libraryId, labels, activeLabelId, onSelect, onCreate, onRename, onProperties, onDelete, hasMore, onLoadMore }: {
  libraryId: number;
  labels: readonly TagItem[];
  activeLabelId: number | null;
  onSelect: (label: TagItem) => void;
  onCreate: () => void;
  onRename: (label: TagItem) => void | Promise<void>;
  onProperties: (label: TagItem) => void | Promise<void>;
  onDelete: (label: TagItem) => void | Promise<void>;
  hasMore?: boolean;
  onLoadMore?: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(true);
  const bodyId = useId();
  const customId = useId();
  const moreRef = useRef<HTMLDivElement>(null);
  const rowLeft = useRef(0);
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(sectionOpen, showAll, libraryId);
  const presets = labels.filter(label => label.presetKey);
  const custom = labels.filter(label => !label.presetKey).sort((left, right) => left.id - right.id);

  const observeMore = showAll && Boolean(hasMore && onLoadMore);
  useEffect(() => {
    const sentinel = moreRef.current;
    if (!sectionOpen || !observeMore || !sentinel || !onLoadMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onLoadMore();
    }, { root: sentinel.closest('.tree-container'), rootMargin: '100px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sectionOpen, observeMore, onLoadMore]);

  const showLabelMenu = (event: MouseEvent<HTMLButtonElement>, label: TagItem) => {
    rowLeft.current = event.currentTarget.getBoundingClientRect().left;
    const properties: ViewerMenuItem = { key: 'properties', label: '属性', actionIcon: 'props', onClick: () => onProperties(label) };
    openMenu(event, label.presetKey ? [properties] : [
      { key: 'rename', label: '重命名', actionIcon: 'rename', onClick: () => onRename(label) },
      properties,
      { type: 'divider', key: 'before-delete' },
      { key: 'delete', label: '删除', actionIcon: 'delete', danger: true, onClick: () => onDelete(label) },
    ]);
  };

  const renderLabel = (label: TagItem) => (
    <LabelButton
      key={label.presetKey || label.id}
      type="button"
      title={label.name}
      aria-pressed={label.id === activeLabelId}
      data-selected={label.id === activeLabelId}
      onClick={() => onSelect(label)}
      onContextMenu={event => showLabelMenu(event, label)}
    >
      <span className="label-icon">
        <FileLabelSwatch color={label.color} presetKey={label.presetKey} />
      </span>
      <span className="label-name">{label.name}</span>
    </LabelButton>
  );

  return (
    <LabelSection aria-label="文件标签">
      <DirectorySectionHeading title="标签" expanded={sectionOpen} controls={bodyId} onToggle={() => setSectionOpen(open => !open)} />
      <DirectorySectionBody id={bodyId} data-expanded={sectionOpen} {...(sectionOpen ? {} : { inert: '' })}>
        <LabelList>
          {presets.map(renderLabel)}
          <LabelButton type="button" aria-expanded={showAll} aria-controls={customId} onClick={() => setShowAll(value => !value)}>
            <span className="label-icon"><AllLabelsIcon /></span>
            <span className="label-name">所有标签…</span>
          </LabelButton>
          <LabelList id={customId} hidden={!showAll}>
            {showAll && <>
              {custom.map(renderLabel)}
              {observeMore && <div ref={moreRef} style={{ height: 1 }} aria-hidden="true" />}
              <LabelButton type="button" onClick={onCreate}>
                <span className="label-icon"><OutlineIcon name="plus" inheritColor /></span>
                新建标签
              </LabelButton>
            </>}
          </LabelList>
        </LabelList>
      </DirectorySectionBody>
      <ViewerContextMenu
        fallback={fallback && { ...fallback, x: rowLeft.current }}
        onClose={closeMenu}
        className="directory-context-menu"
        ariaLabel="文件标签操作"
      />
    </LabelSection>
  );
}
