import { filePosition, fileWorkId } from '@/features/personal-activity/file-activity';
import { useVisibleActivity } from '@/features/personal-activity/use-visible-activity';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { IconChevronRightStroked } from '@douyinfe/semi-icons';
import { ViewerContextMenu } from '@/components/ui/context-menu/viewer-context-menu';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { getNodeTypeLabel } from '@/features/file-identity';
import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { useI18n } from '@/shared/i18n/react';
import { formatSize } from '@/utils/formatSize';
import type { useFileListPreviews } from '../hooks/useFileListPreviews';
import { DISCLOSURE_MS, type NodeRow, type PageEnd, type ResultBranch, type ResultRow, type useFileResultTree } from '../hooks/useFileResultTree';
import { fileResultName, useFileResultMenu, type FileResultMenuOptions } from '../hooks/useFileResultMenu';
import { getSingleVideoNodeId } from '../hooks/useFileLabelVideoSources';
import { createFileResultDateFormatter } from '../services/file-result-dates';
import { FileGridArtwork, FileGridItem } from './FileGridItem';
import { FileLabelDots } from './FileLabelDots';
import { getFileLabelFolderArtwork } from './FileLabelFolderArtwork';
import { FileLabelVideoPoster } from './FileLabelVideoPoster';
import { PreviewSlot, ResultsStatus, StatusButton } from './file-label-results.styles';
import {
  FileResultsBranch, FileResultsColumns, FileResultsFiller, FileResultsGrid,
  FileResultsList, FileResultsRow, FileResultsSurface, FileResultsTile,
} from './file-results.styles';

interface FileResultsProps extends FileResultMenuOptions<NodeRow> {
  gridStyle?: CSSProperties;
  previews: ReturnType<typeof useFileListPreviews>;
  getTags: (row: NodeRow) => readonly FileLabelBadge[] | undefined;
  getTime: (row: NodeRow) => number;
  tree: ReturnType<typeof useFileResultTree>;
}

function Branch({ id, branch, finish, children }: {
  id: string;
  branch: ResultBranch;
  finish: FileResultsProps['tree']['finishMotion'];
  children: ReactNode;
}) {
  const { key, motion, pending } = branch;
  const closing = motion?.kind === 'closing';
  const waiting = pending && motion?.kind === 'opening';
  useLayoutEffect(() => {
    if (!motion) return;
    // Reveal a slow request after one arrow turn. Cancelled transitions still need a fallback.
    const timer = setTimeout(() => finish(key, motion), waiting ? DISCLOSURE_MS : DISCLOSURE_MS + 100);
    return () => clearTimeout(timer);
  }, [key, motion, waiting, finish]);
  return <FileResultsBranch role="none" data-branch-motion={motion?.kind} data-waiting={waiting}
    {...(closing ? { inert: '', 'aria-hidden': true } : {})}
    onTransitionEnd={event => {
      if (motion && event.target === event.currentTarget && event.propertyName === 'grid-template-rows') finish(key, motion);
    }}>
    <ul role="group" id={id}>{children}</ul>
  </FileResultsBranch>;
}

export function FileResults(props: FileResultsProps) {
  const { locale, t } = useI18n();
  const listId = useId();
  const { gridStyle, previews, getTags, getTime, tree, onOpen } = props;
  const { rows, nodeRows: items, selection } = tree;
  const isGrid = !!gridStyle;
  const isLabel = props.removal.kind === 'label';
  const { focused, highlighted, setFocusKey, select, selectOne, handleSelectionKey, moveFocus } = selection;
  const activityRows = useMemo(() => items.map(({ node }) => ({ id: node.id, workId: fileWorkId(node) })), [items]);
  const summaries = useVisibleActivity(tree.viewport, props.libraryId, props.active, activityRows);
  const { showMenu, closeMenu, fallback } = useFileResultMenu(props, summaries);
  const formatDate = createFileResultDateFormatter(locale);
  const List = isGrid ? FileResultsGrid : FileResultsList;

  function contextMenu(event: MouseEvent<HTMLElement>, row: NodeRow) {
    const selected = highlighted.has(row.key);
    if (!selected) selectOne(row.key);
    showMenu(event, selected ? items.filter(item => highlighted.has(item.key)) : [row], selection.onRemoved);
  }

  function handleKey(event: KeyboardEvent<HTMLElement>, row: NodeRow) {
    if (handleSelectionKey(event) || event.altKey || event.metaKey || event.ctrlKey) return;
    const key = event.key;
    if (event.target !== event.currentTarget && (key === 'Enter' || key === ' ')) return;
    const index = items.indexOf(row);
    if (key === 'Enter') {
      if (!event.repeat) onOpen(row, isGrid);
    } else if (key === ' ') selectOne(row.key);
    else if (key === 'Home') moveFocus(items[0]?.key);
    else if (key === 'End') moveFocus(items.at(-1)?.key);
    else if (!isGrid && key === 'ArrowLeft') {
      if (tree.expanded.has(row.key)) tree.toggle(row);
      else moveFocus(row.parentKey);
    } else if (!isGrid && key === 'ArrowRight') {
      if (row.node.type !== 'dir') return;
      if (!tree.expanded.has(row.key)) tree.toggle(row);
      else if (items[index + 1]?.parentKey === row.key) moveFocus(items[index + 1].key);
    } else if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) {
      const grid = isGrid && event.currentTarget.closest('ul');
      const vertical = key === 'ArrowUp' || key === 'ArrowDown';
      const step = grid && vertical ? getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length : 1;
      moveFocus(items[index + (key === 'ArrowDown' || key === 'ArrowRight' ? step : -step)]?.key);
    } else return;
    event.preventDefault();
  }

  function renderRow(row: ResultRow): ReactNode {
    if ('children' in row) return <Branch key={`${row.key}/group`} id={`${listId}-${row.key}-group`} branch={row} finish={tree.finishMotion}>
      {row.children.map(renderRow)}
    </Branch>;
    if (!('node' in row)) return <PageFooter key={row.key} end={row} tree={tree} visible={props.active && !row.closing} />;
    const { node, key } = row;
    const name = fileResultName(node);
    const tags = getTags(row);
    const position = filePosition(summaries.get(fileWorkId(node)), t);
    const time = getTime(row);
    const date = Number.isFinite(time) ? formatDate(time) : undefined;
    const selected = highlighted.has(key);
    const open = () => onOpen(row, isGrid);
    const click = (event: MouseEvent<HTMLElement>) => {
      if (event.detail >= 2) return;
      select(key, event);
      if (event.detail === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey) open();
    };
    const itemProps = {
      'data-file-label-result': isLabel ? node.id : undefined, 'data-result-key': key, 'data-grid-select-key': key,
      tabIndex: focused === key ? 0 : -1,
      onFocus: () => setFocusKey(key),
      onContextMenu: (event: MouseEvent<HTMLElement>) => contextMenu(event, row),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => handleKey(event, row),
    };
    const openProps = {
      className: 'result-open', 'aria-label': t('recent.open', { name }),
      'aria-description': position || undefined,
      title: isGrid && date ? `${node.path || name}\n${date.title}` : node.path || name,
      onClick: click, onDoubleClick: open,
    };
    if (isGrid) return <FileResultsTile key={key}>
      <FileGridItem {...itemProps} {...openProps} node={node} name={name} tags={tags} previews={previews} selected={selected} activityPosition={position} />
    </FileResultsTile>;

    const metadataId = `${listId}-${key}`;
    const kind = getNodeTypeLabel(node, t);
    const expandable = node.type === 'dir';
    const expanded = expandable ? tree.expanded.has(key) : undefined;
    const videoId = !expandable && getSingleVideoNodeId(node);
    const preview = expandable ? getFileLabelFolderArtwork() : <FileGridArtwork node={node} name={name} previews={previews} />;
    return <FileResultsRow key={key} {...itemProps} {...previews.getPreviewAttributes(node)}
      role="treeitem" aria-level={row.depth + 1} aria-owns={expanded ? `${metadataId}-group` : undefined}
      aria-expanded={expanded} aria-selected={selected} className={selected ? 'is-selected' : undefined}
      style={{ '--result-depth': row.depth } as CSSProperties}
      onClick={event => { if (event.target === event.currentTarget) click(event); }}>
      {expandable && <button type="button" className="file-label-disclosure" tabIndex={-1} data-expanded={expanded}
        aria-label={t(expanded ? 'tags.results.collapse' : 'tags.results.expand', { name })}
        onClick={() => tree.toggle(row)}>
        <IconChevronRightStroked aria-hidden="true" />
      </button>}
      <button type="button" {...openProps} tabIndex={-1} aria-describedby={`${metadataId}-size ${metadataId}-kind ${metadataId}-labels`}>
        <span className="result-entry">
          <PreviewSlot aria-hidden="true">
            {videoId ? <FileLabelVideoPoster nodeId={videoId} updatedAt={node.previewVideoUpdatedAt ?? node.updatedAt}
              sources={previews.videoSources} fallback={preview} /> : preview}
          </PreviewSlot>
          <span className="result-name">{name}</span>
        </span>
        <span className="result-size" id={`${metadataId}-size`}>
          {node.type === 'file' && node.fileSize != null ? formatSize(node.fileSize, locale) : '—'}
        </span>
        <span className="result-kind" id={`${metadataId}-kind`} title={kind}>{kind}</span>
        <span className="result-labels" id={`${metadataId}-labels`}><FileLabelDots tags={tags} /></span>
        <span className="result-position" title={position || undefined}>{position}</span>
        <time className="result-date" dateTime={date && new Date(time).toISOString()} title={date?.title}>{date?.label ?? '—'}</time>
      </button>
    </FileResultsRow>;
  }

  const list = <List className={isGrid && isLabel ? 'file-label-results-grid' : undefined} style={gridStyle}
    role={isGrid ? undefined : 'tree'} aria-multiselectable={isGrid ? undefined : true}
    aria-label={t(isLabel ? 'tags.results.tree' : 'recent.listLabel')}>
    {rows.map(renderRow)}
  </List>;

  return <>
    {!isGrid && items.length > 0 && <FileResultsColumns className="result-columns" aria-hidden="true">
      <span>{t('tags.results.name')}</span>
      <span className="result-size">{t('files.properties.size')}</span>
      <span className="result-kind">{t('tags.results.type')}</span>
      <span className="result-labels">{t('tags.sidebar.title')}</span>
      <span className="result-position">{t('activity-cards.position')}</span>
      <span className="result-date">{t(isLabel ? 'tags.results.updatedAt' : 'recent.openedAt')}</span>
    </FileResultsColumns>}
    {!isGrid && items.length > 0 ? <FileResultsSurface ref={tree.surface}>
      <FileResultsFiller data-first-row="plain" aria-hidden="true" />
      {list}
    </FileResultsSurface> : list}
    {selection.box}
    <ViewerContextMenu fallback={fallback} onClose={closeMenu} ariaLabel={t(isLabel ? 'tags.results.menu' : 'recent.menuLabel')} />
  </>;
}

function PageFooter({ end, tree, visible }: { end: PageEnd; tree: FileResultsProps['tree']; visible: boolean }) {
  const { pages, viewport } = tree;
  const automatic = end.depth === 0;
  const { t } = useI18n();
  const { page, parentId, keyword, depth } = end;
  const layoutWindow = useViewerLayoutWindow();
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (visible && (!page || (page.stale && !page.error))) void pages.load(parentId, keyword);
  }, [visible, page, pages, parentId, keyword]);
  useEffect(() => {
    const button = buttonRef.current;
    if (!automatic || !visible || !page?.cursor || page.loading || page.error || !button || typeof layoutWindow.IntersectionObserver === 'undefined') return;
    let active = true;
    const observer = new layoutWindow.IntersectionObserver(events => {
      if (active && events.some(event => event.isIntersecting)) void pages.load(parentId, keyword, true);
    }, { root: viewport.current, rootMargin: '80px 0px' });
    observer.observe(button);
    return () => { active = false; observer.disconnect(); };
  }, [automatic, visible, page, pages, parentId, keyword, viewport, layoutWindow]);


  if (page && !page.loading && !page.error && !page.cursor && page.entries.length) return null;
  return <ResultsStatus data-inline={depth > 0} style={{ '--result-depth': depth } as CSSProperties}>
    {page?.invalidFilter ? <span role="alert">{t('tags.results.invalidFilter')}</span>
      : page?.error ? <><span role="alert">{t('tags.results.failed')}</span><StatusButton type="button" onClick={() => void pages.load(parentId, keyword)}>{t('common.retry')}</StatusButton></>
      : !page || page.loading ? <span role="status">{t('tags.results.loading')}</span>
      : page.cursor ? <StatusButton type="button" ref={buttonRef} onClick={() => void pages.load(parentId, keyword, true)}>{t('tags.results.more')}</StatusButton>
      : <span role="status">{keyword ? t('tags.results.noMatch') : parentId === null ? t('tags.results.empty') : t('tags.results.emptyFolder')}</span>}
  </ResultsStatus>;
}
