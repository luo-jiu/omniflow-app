import { fileWorkId } from '@/features/personal-activity/file-activity';
import { activityMenuItems, type ActivitySummary } from '@/features/personal-activity';
import { isMediaDirectoryType } from '@/shared/file-viewer-types';
import type { MouseEvent } from 'react';
import { useViewerContextMenu, type ViewerMenuAction } from '@/components/ui/context-menu/viewer-context-menu';
import { useLibraryWorkspaceControls } from '@/contexts/library-workspace-controls.context';
import { useLibraryDownload } from '@/features/file-explorer/hooks/useLibraryDownload';
import { isDownloadExcluded } from '@/features/file-identity/download-policy';
import { buildViewerNodeMenu } from '@/features/file-viewer/viewer-node-menu';
import { useI18n } from '@/shared/i18n/react';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import type { FileLabelResult } from '../services/file-label-results.api';

export function fileResultName(node: FileLabelResult) {
  return node.type === 'file' ? buildFileFullName(node.name, node.ext) : node.name;
}

export interface FileResultRow {
  key: string;
  node: FileLabelResult;
}

export interface FileResultMenuOptions<Row extends FileResultRow> {
  libraryId: number;
  active: boolean;
  scope: string;
  revision?: number;
  onOpen: (row: Row, gridGesture: boolean) => void;
  canOpen?: (node: FileLabelResult) => boolean;
  alternateOpen?: (row: Row) => ViewerMenuAction | undefined;
  onReveal?: (node: FileLabelResult) => void;
  removal: {
    kind: 'label' | 'recent';
    eligible?: (rows: Row[]) => Row[];
    run: (rows: Row[]) => Promise<readonly number[]>;
  };
}

export function useFileResultMenu<Row extends FileResultRow>({
  libraryId, active, scope, revision, onOpen, canOpen, alternateOpen, onReveal, removal,
}: FileResultMenuOptions<Row>, summaries?: ReadonlyMap<number, ActivitySummary>) {
  const { locale, t } = useI18n();
  const { fileLabelPicker } = useLibraryWorkspaceControls();
  const { fallback, closeMenu, openMenu } = useViewerContextMenu(active, JSON.stringify([scope, locale]), libraryId, revision);
  const download = useLibraryDownload(active, libraryId, scope, revision);

  function showMenu(event: MouseEvent<HTMLElement>, rows: Row[], onRemoved: (ids: readonly number[]) => void) {
    // Expanded paths may lead to the same node. Freeze the targets before opening a native menu.
    const targets = [...new Map(rows.map(row => [row.node.id, row])).values()];
    const [first] = targets;
    const single = rows.length === 1;
    const workId = fileWorkId(first.node);
    const primary: ViewerMenuAction[] = [];
    if (single) {
      if (!canOpen || canOpen(first.node)) primary.push({
        key: 'open', label: t('tags.results.open'), actionIcon: 'open', onClick: () => onOpen(first, false),
      });
      const alternate = alternateOpen?.(first);
      if (alternate) primary.push(alternate);
    }

    const downloads = targets.filter(({ node }) => !isDownloadExcluded(node))
      .map(({ node }) => ({ id: node.id, type: node.type, name: fileResultName(node) }));
    const labels: ViewerMenuAction[] = [];
    if (fileLabelPicker?.libraryId === libraryId) {
      labels.push({
        key: 'file-labels', actionIcon: 'file-labels',
        label: single ? t('files.menu.tags') : t('files.menu.tagItems', { count: targets.length }),
        onClick: () => fileLabelPicker.open(targets.map(row => row.node.id), single ? fileResultName(first.node) : undefined),
      });
    }
    const removable = removal.eligible?.(targets) ?? targets;
    if (removable.length) {
      const recent = removal.kind === 'recent';
      const count = removable.length;
      labels.push({
        key: recent ? 'remove-recent' : 'remove-label', actionIcon: recent ? 'delete' : 'file-labels',
        label: recent
          ? single ? t('recent.remove') : t('recent.removeItems', { count })
          : single ? t('tags.results.remove') : t('tags.results.removeItems', { count }),
        onClick: async () => onRemoved(await removal.run(removable)),
      });
    }
    const point = event.clientX === 0 && event.clientY === 0 ? event.currentTarget.getBoundingClientRect() : undefined;
    openMenu(event, buildViewerNodeMenu(t, {
      primary,
      locate: single && onReveal ? { key: 'locate', onClick: () => onReveal(first.node) } : undefined,
      download: downloads.length ? () => download(single ? downloads[0] : downloads) : undefined,
      downloadLabel: single ? undefined : downloads.length === targets.length
        ? t('files.menu.downloadItems', { count: downloads.length })
        : t('files.menu.downloadSubset', { count: downloads.length, total: targets.length }),
      labels,
      activity: single && summaries && (first.node.type === 'file' || isMediaDirectoryType(first.node.builtInType?.toUpperCase()))
        ? activityMenuItems(libraryId, workId, summaries.get(workId), t) : undefined,
    }), point && { x: point.left, y: point.bottom });
  }
  return { fallback, closeMenu, showMenu };
}
