import { useI18n } from '@/shared/i18n/react';
import { useEffect, useId, useRef, useState, type MouseEvent } from 'react';
import { DndContext, PointerSensor, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import styled from 'styled-components';
import { buttonStyles, selectableItemStyles } from '@/components/ui/theme-foundation-styles';
import { DIRECTORY_SECTION_FONT_SIZE, DirectorySectionBody, DirectorySectionHeading } from '@/features/file-explorer/components/directory-tree/DirectorySection';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { useViewerContextMenu, ViewerContextMenu, type ViewerMenuItem } from '@/components/ui/context-menu/viewer-context-menu';
import { getFileLabelOrderKey, QUICK_FILE_LABEL_COUNT, type FileLabelOrderKey } from '../services/file-label-quick-actions';

const LabelSection = styled.section`
  min-width: 0;

  > ${DirectorySectionBody} { margin: 2px var(--tree-section-inset, 10px) 0; }
`;

const LabelList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  > * { flex-shrink: 0; }

  &:has(> [data-label-dragging]) {
    cursor: grabbing;
    /* Keep hit testing on the stationary list while rows slide past the pointer. */
    > button { pointer-events: none; }

    /* The fixed divider sits above displaced rows and below the dragged label. */
    > button[aria-expanded] { z-index: 1; }
  }
`;

const LabelButton = styled.button`
  &:not([data-label-dragging]) { ${selectableItemStyles} }
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 24px;
  padding-block: 0;
  padding-inline: var(--tree-tag-padding, 6px);
  border: 0;
  border-radius: var(--app-radius-small);
  color: var(--app-text);
  font: inherit;
  font-size: ${DIRECTORY_SECTION_FONT_SIZE};
  text-align: left;
  cursor: pointer;

  &[data-label-dragging='true'] {
    position: relative;
    z-index: 2;
    background: transparent;
    box-shadow: none;
    transition: none;
  }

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

const DisabledLabels = styled.div`
  margin-top: 4px;
  padding-block-start: 4px;
  border-block-start: 1px solid var(--app-border);
  color: var(--app-text-secondary);
  font-size: ${DIRECTORY_SECTION_FONT_SIZE};

  h3 {
    margin: 0;
    padding-inline: var(--tree-tag-padding, 6px);
    font: inherit;
    line-height: 24px;
    font-weight: 600;
  }

  .disabled-label {
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px;
    min-height: 26px;
    padding-inline-start: var(--tree-tag-padding, 6px);
  }

  .label-icon { display: grid; place-items: center; }
  .label-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  button {
    ${buttonStyles('quiet')}
    border: 0;
    border-radius: var(--app-radius-small);
    padding: 0 6px;
    line-height: 24px;
    color: var(--form-action-text, var(--app-accent));
    cursor: pointer;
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

function SortableLabel({ label, selected, onSelect, onMenu, onMove }: {
  label: TagItem;
  selected: boolean;
  onSelect: () => void;
  onMenu: (event: MouseEvent<HTMLButtonElement>) => void;
  onMove: (step: number) => void;
}) {
  const { isDragging, listeners, setNodeRef, transform, transition } = useSortable({ id: getFileLabelOrderKey(label) });
  return (
    <LabelButton
      ref={setNodeRef}
      type="button"
      aria-pressed={selected}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      data-selected={selected}
      data-label-dragging={isDragging || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...listeners}
      onClick={onSelect}
      onContextMenu={onMenu}
      onKeyDown={event => {
        if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return;
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        event.stopPropagation();
        onMove(event.key === 'ArrowUp' ? -1 : 1);
      }}
    >
      <span className="label-icon">
        <FileLabelSwatch color={label.color} presetKey={label.presetKey} />
      </span>
      <span className="label-name">{label.name}</span>
    </LabelButton>
  );
}

export function FileLabelSidebar({ libraryId, labels, disabledLabels, onEnable, activeLabelId, onSelect, onReorder, onCreate, onRename, onProperties, onDelete, hasMore, onLoadMore }: {
  libraryId: number;
  labels: readonly TagItem[];
  disabledLabels: readonly TagItem[];
  onEnable: (label: TagItem) => Promise<void>;
  activeLabelId: number | null;
  onSelect: (label: TagItem) => void;
  onReorder: (source: FileLabelOrderKey, target: FileLabelOrderKey) => void;
  onCreate: () => void | Promise<void>;
  onRename: (label: TagItem) => void | Promise<void>;
  onProperties: (label: TagItem) => void | Promise<void>;
  onDelete: (label: TagItem) => void | Promise<void>;
  hasMore?: boolean;
  onLoadMore?: () => void;
}) {
  const { t } = useI18n();
  const [enablingId, setEnablingId] = useState<number>();
  const [showAll, setShowAll] = useState(false);
  const [sectionOpen, setSectionOpen] = useState(true);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const bodyId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const rowLeft = useRef(0);
  const { openMenu, closeMenu, fallback } = useViewerContextMenu(sectionOpen, showAll, libraryId);
  const visibleLabels = showAll ? labels : labels.slice(0, QUICK_FILE_LABEL_COUNT);
  const visibleKeys = visibleLabels.map(getFileLabelOrderKey);

  const observeMore = showAll && Boolean(hasMore && onLoadMore);
  useEffect(() => {
    const sentinel = moreRef.current;
    const root = listRef.current?.closest('.tree-container');
    if (!sectionOpen || !observeMore || !sentinel || !root || !onLoadMore || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onLoadMore();
    }, { root, rootMargin: '100px 0px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sectionOpen, observeMore, onLoadMore]);

  const showLabelMenu = (event: MouseEvent<HTMLButtonElement>, label: TagItem) => {
    rowLeft.current = event.currentTarget.getBoundingClientRect().left;
    const create: ViewerMenuItem = { key: 'new-label', label: t('files.menu.newTag'), actionIcon: 'new-label', onClick: onCreate };
    const properties: ViewerMenuItem = { key: 'properties', label: t('files.menu.properties'), actionIcon: 'props', onClick: () => onProperties(label) };
    openMenu(event, label.presetKey ? [create, properties] : [
      create,
      { key: 'rename', label: t('tags.management.rename'), actionIcon: 'rename', onClick: () => onRename(label) },
      properties,
      { type: 'divider', key: 'before-delete' },
      { key: 'delete', label: t('files.menu.delete'), actionIcon: 'delete', danger: true, onClick: () => onDelete(label) },
    ]);
  };

  const findVisibleDropTarget: CollisionDetection = ({ active, droppableRects, pointerCoordinates: point }) => {
    const list = listRef.current;
    if (!list || !point || !list.contains(list.ownerDocument.elementFromPoint(point.x, point.y))) return [];

    // Split gaps (including “All Labels”) between the two original row positions.
    // A missing target would reset every sortable transform for a frame.
    let previousId: FileLabelOrderKey | undefined;
    let previousBottom = 0;
    for (const id of visibleKeys) {
      const rect = droppableRects.get(id);
      if (!rect) continue;
      const bottom = rect.bottom;
      if (point.y <= bottom) {
        if (previousId !== undefined && point.y <= (previousBottom + rect.top) / 2) return [{ id: previousId }];
        return [{ id }];
      }
      previousId = id;
      previousBottom = bottom;
    }
    // The collapsed list ends with a toggle, not another drop slot.
    return [{ id: active.id }];
  };

  function dropLabel({ active, over }: DragEndEvent) {
    const source = visibleKeys.find(key => key === active.id);
    const target = visibleKeys.find(key => key === over?.id);
    if (source !== undefined && target !== undefined && source !== target) onReorder(source, target);
  }

  const rows = visibleLabels.map((label, index) => {
    const key = getFileLabelOrderKey(label);
    return <SortableLabel key={key} label={label} selected={label.id === activeLabelId}
      onSelect={() => onSelect(label)} onMenu={event => showLabelMenu(event, label)}
      onMove={step => {
        const target = visibleKeys[index + step];
        if (target !== undefined) onReorder(key, target);
      }} />;
  });
  rows.splice(QUICK_FILE_LABEL_COUNT, 0, <LabelButton key="all-labels" type="button" aria-expanded={showAll}
    onClick={() => setShowAll(value => !value)}>
    <span className="label-icon"><AllLabelsIcon /></span>
    <span className="label-name">{t('tags.sidebar.all')}</span>
  </LabelButton>);

  return (
    <LabelSection aria-label={t('tags.sidebar.section')}>
      <DirectorySectionHeading title={t('tags.sidebar.title')} expanded={sectionOpen} controls={bodyId} onToggle={() => setSectionOpen(open => !open)} />
      <DirectorySectionBody id={bodyId} data-expanded={sectionOpen} {...(sectionOpen ? {} : { inert: '' })}>
        <DndContext sensors={sensors} collisionDetection={findVisibleDropTarget} onDragEnd={dropLabel}>
          <SortableContext items={visibleKeys} strategy={verticalListSortingStrategy}>
            <LabelList ref={listRef}>
              {rows}
              {showAll && disabledLabels.length > 0 && (
                <DisabledLabels role="group" aria-label={t('tags.sidebar.disabled')}>
                  <h3>{t('tags.sidebar.disabled')}</h3>
                  {disabledLabels.map(label => (
                    <div className="disabled-label" key={label.id}>
                      <span className="label-icon"><FileLabelSwatch color={label.color} presetKey={label.presetKey} /></span>
                      <span className="label-name" title={label.name}>{label.name}</span>
                      <button type="button" aria-label={t('tags.sidebar.enableNamed', { name: label.name })}
                        aria-busy={enablingId === label.id} disabled={enablingId !== undefined}
                        onClick={async () => {
                          setEnablingId(label.id);
                          try { await onEnable(label); } finally { setEnablingId(undefined); }
                        }}>
                        {t('tags.sidebar.enable')}
                      </button>
                    </div>
                  ))}
                </DisabledLabels>
              )}
              {observeMore && <div ref={moreRef} style={{ height: 1 }} aria-hidden="true" />}
            </LabelList>
          </SortableContext>
        </DndContext>
      </DirectorySectionBody>
      <ViewerContextMenu
        fallback={fallback && { ...fallback, x: rowLeft.current }}
        onClose={closeMenu}
        className="directory-context-menu"
        ariaLabel={t('tags.sidebar.actions')}
      />
    </LabelSection>
  );
}
