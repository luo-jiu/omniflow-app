import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { API_CONFIG } from '@/config/api';
import { matchesLibraryMutationScope, subscribeLibraryNodesMutated } from '@/features/file-explorer/services/node-mutation-events';
import { getChildrenByNodeId } from '@/features/file-explorer/services/file.api';
import { resolveDirectoryPreview, type DirectoryPreview } from '@/features/file-explorer/services/directory-preview';
import { normalizeAgentNodeConfigFields } from '@/shared/agent/agent-node-config';

export function isDirectoryViewer(tab: FileViewerTab) {
  return tab.fileType?.endsWith('_archive') || tab.fileType === 'gallery' || tab.fileType === 'comic'
    || tab.fileType === 'asmr' || (tab.fileType === 'video' && tab.tabTypeLabel === 'VIDEO');
}

export function watchDirectoryViewerChanges(
  accountScope: string | null, libraryId: number | null,
  handlers: {
    tabs: () => readonly FileViewerTab[];
    refresh: (parentIds: Set<number>) => void;
    replace: (tab: FileViewerTab, preview: DirectoryPreview | null) => void;
  },
) {
  if (!accountScope || !libraryId) return;
  const backend = API_CONFIG.BASE_URL;
  let active = true;
  let sequence = 0;
  // The batch result can arrive after a more recent edit to just one of its children.
  const revisions = new WeakMap<FileViewerTab, number>();
  const reconfigure = async (tab: FileViewerTab, config: unknown, revision: number) => {
    if (!tab.nodeId || (revisions.get(tab) ?? 0) > revision) return;
    revisions.set(tab, revision);
    const current = () => active && API_CONFIG.BASE_URL === backend && revisions.get(tab) === revision && handlers.tabs().includes(tab);
    const { builtInType, archiveMode } = normalizeAgentNodeConfigFields(config);
    if (!current() || !builtInType || archiveMode === undefined) return;
    const resource = resolveDirectoryPreview(libraryId, tab.nodeId, builtInType, archiveMode, current, true);
    const preview = resource instanceof Promise ? await resource : resource;
    if (current() && (preview?.fileUrl !== tab.fileUrl || preview.fileType !== tab.fileType)) handlers.replace(tab, preview);
  };
  const unsubscribe = subscribeLibraryNodesMutated(async event => {
    if (API_CONFIG.BASE_URL !== backend || !matchesLibraryMutationScope(event, accountScope, backend, libraryId)) return;
    const revision = ++sequence;
    if (event.childrenChange) {
      const { kind, parentId } = event.childrenChange;
      handlers.refresh(new Set([parentId]));
      if (kind === 'sorted') return;
      // The tree can be collapsed, so do not assume the loaded rows cover every open tab.
      const open = new Map(handlers.tabs()
        .filter(tab => tab.libraryId === libraryId && tab.nodeId !== parentId && isDirectoryViewer(tab))
        .map(tab => [tab.nodeId, tab]));
      if (!open.size) return;
      const children = await getChildrenByNodeId(parentId, libraryId);
      await Promise.all(children.map(child => {
        if (child?.type !== 'dir' || child.libraryId !== libraryId || child.parentId !== parentId) return;
        const tab = open.get(child.id);
        if (tab) return reconfigure(tab, child, revision);
      }));
      return;
    }
    if (!event.configChanged || !event.nodeId) return;
    const parents = new Set(event.affectedParentIds);
    if (event.parentId) parents.add(event.parentId);
    parents.delete(event.nodeId);
    if (parents.size) handlers.refresh(parents);
    // A file's own type flags do not replace its editor or drop its draft.
    if (event.type === 'file') return;
    const tab = handlers.tabs().find(item => item.libraryId === libraryId && item.nodeId === event.nodeId);
    if (tab && isDirectoryViewer(tab)) await reconfigure(tab, event, revision);
  });
  return () => { active = false; unsubscribe(); };
}
