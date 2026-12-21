import { resolveFileTabId, type FileViewerContextType } from '@/contexts/file-viewer.context';
import { localPreviewUrl } from '@/features/file-viewer/services/local-preview';
import { resolvePreviewFileType } from '@/utils/preview-file-type';
import { focusWorkspacePane, locateWorkspaceTab, singleWorkspaceTab, type WorkspaceTabLayout } from './layout';
import type { LocalFileDropTarget } from './local-file-drop';

export function describeLocalFiles(paths: readonly string[]) {
  const files = [];
  let skipped = 0;
  for (const path of new Set(paths)) {
    const name = path.split(/[\\/]/u).pop() ?? '';
    const dot = name.lastIndexOf('.');
    const type = resolvePreviewFileType(undefined, dot > 0 ? name.slice(dot + 1) : '', name);
    if (!name || type === 'other') {
      skipped++;
      continue;
    }
    const url = localPreviewUrl(path);
    files.push({ name, type, url, id: resolveFileTabId(url) });
  }
  return { files, skipped };
}

export type LocalFiles = ReturnType<typeof describeLocalFiles>['files'];

/** Opening an existing tab must not change the viewer, its media or its split. */
export function openLocalTabs(owner: FileViewerContextType, files: LocalFiles, label: string,
  layout: WorkspaceTabLayout, windowId: string, target: LocalFileDropTarget) {
  const placement = placeLocalFiles(layout, windowId, files, target);
  if (!placement) return;
  const existing = new Set(owner.tabs.map(tab => tab.id));
  for (const file of files) {
    if (!existing.has(file.id)) {
      owner.setFileUrl(file.url, file.name, file.type, null, { recordRecent: false, tabTypeLabel: label });
    }
  }
  const strip = placement.layout.windows[placement.windowId];
  if (target.kind === 'rail' || target.side) {
    owner.commitTabOrder(strip.tabs.flatMap(group => group.right ? [group.left, group.right] : [group.left]));
  }
  owner.activateTab(placement.activeFile);
  return placement;
}

export function placeLocalFiles(layout: WorkspaceTabLayout, windowId: string, files: LocalFiles, target: LocalFileDropTarget) {
  const win = layout.windows[windowId];
  if (!win || !files.length) return;
  const open = new Set(Object.values(layout.windows).flatMap(w => w.tabs.flatMap(tab => [tab.left, tab.right])));
  const added = files.filter(file => !open.has(file.id)).map(file => file.id);
  if (!added.length) {
    const existing = locateWorkspaceTab(layout, files[0].id)!;
    const selected = focusWorkspacePane(layout, existing.windowId, existing.tab.id, existing.tab.left === files[0].id ? 'left' : 'right');
    return { layout: selected, windowId: existing.windowId, activeFile: files[0].id };
  }
  const tabs = [...win.tabs];
  const activeIndex = tabs.findIndex(tab => tab.id === win.activeId);
  const active = tabs[activeIndex];
  let activeId = added[0];
  if (target.kind === 'body' && target.side && active?.split) {
    // A drop replaces only the hit pane. Keep the displaced document open next to the pair.
    const displaced = active[target.side];
    const pair = { ...active, [target.side]: activeId, focus: target.side };
    if (pair.id === displaced) pair.id = pair.left;
    activeId = pair.id;
    const remaining = added.slice(1).map(singleWorkspaceTab);
    if (displaced) remaining.push(singleWorkspaceTab(displaced));
    tabs.splice(activeIndex, 1, pair, ...remaining);
  } else {
    const before = target.kind === 'rail' ? tabs.findIndex(tab => tab.id === target.beforeId) : -1;
    tabs.splice(before < 0 ? tabs.length : before, 0, ...added.map(singleWorkspaceTab));
  }
  return { layout: { windows: { ...layout.windows, [windowId]: { tabs, activeId } } }, windowId, activeFile: added[0] };
}
