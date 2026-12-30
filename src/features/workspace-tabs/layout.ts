/** Layout references content IDs from the file/label owners. No viewer data lives here. */
export type WorkspacePaneSide = 'left' | 'right';

export interface WorkspaceTabGroup {
  id: string;
  left: string;
  right: string | null;
  split: boolean;
  focus: WorkspacePaneSide;
  ratio: number;
}

export interface WorkspaceTabWindow {
  tabs: WorkspaceTabGroup[];
  activeId: string | null;
}

export interface WorkspaceTabLayout {
  windows: Record<string, WorkspaceTabWindow>;
}

export const MAIN_WORKSPACE_WINDOW = 'main';

// Both panes stay visible even when only one has keyboard focus.
export function visibleWorkspaceContentIds(layout: WorkspaceTabLayout, mainVisible: boolean): Set<string> {
  const ids = new Set<string>();
  for (const [id, group] of Object.entries(layout.windows)) {
    if (id === MAIN_WORKSPACE_WINDOW && !mainVisible) continue;
    const selected = group.tabs.find(tab => tab.id === group.activeId);
    if (!selected) continue;
    ids.add(selected.left);
    if (selected.right) ids.add(selected.right);
  }
  return ids;
}

export function singleWorkspaceTab(contentId: string): WorkspaceTabGroup {
  return { id: contentId, left: contentId, right: null, split: false, focus: 'left', ratio: 50 };
}

export function createWorkspaceTabLayout(ids: readonly string[] = [], activeId: string | null = null): WorkspaceTabLayout {
  const tabs = [...new Set(ids)].map(singleWorkspaceTab);
  return {
    windows: {
      [MAIN_WORKSPACE_WINDOW]: {
        tabs,
        activeId: tabs.find(tab => tab.id === activeId)?.id ?? tabs[0]?.id ?? null,
      },
    },
  };
}

export function getWorkspaceSplitState(tab: WorkspaceTabGroup): 'single' | 'pending' | 'paired' {
  if (!tab.split) return 'single';
  return tab.right === null ? 'pending' : 'paired';
}

export function locateWorkspaceTab(layout: WorkspaceTabLayout, contentId: string) {
  for (const [windowId, window] of Object.entries(layout.windows)) {
    const tab = window.tabs.find(item => item.left === contentId || item.right === contentId);
    if (tab) return { windowId, tab };
  }
}

function withWindow(layout: WorkspaceTabLayout, windowId: string, window: WorkspaceTabWindow): WorkspaceTabLayout {
  if (layout.windows[windowId] === window) return layout;
  return { windows: { ...layout.windows, [windowId]: window } };
}

/** Keep selection at the removed group's position (or its predecessor at the end). */
function afterRemoval(window: WorkspaceTabWindow, tabs: WorkspaceTabGroup[], replacementId?: string): WorkspaceTabWindow {
  const remainingIds = new Set(tabs.map(tab => tab.id));
  if (replacementId !== undefined) return { tabs, activeId: replacementId };
  if (window.activeId !== null && remainingIds.has(window.activeId)) return { tabs, activeId: window.activeId };
  const index = window.tabs.findIndex(tab => tab.id === window.activeId);
  const next = window.tabs.slice(index + 1).find(tab => remainingIds.has(tab.id));
  return { tabs, activeId: next?.id ?? tabs.at(-1)?.id ?? null };
}

function survivingGroup(tab: WorkspaceTabGroup, left: boolean, right: boolean): WorkspaceTabGroup | null {
  if (!left) return right && tab.right !== null ? singleWorkspaceTab(tab.right) : null;
  if (tab.right !== null && !right) return singleWorkspaceTab(tab.left);
  return tab;
}

/** External owners may open, close, or replace either member of a split independently. */
export function reconcileWorkspaceTabs(layout: WorkspaceTabLayout, ids: readonly string[]): WorkspaceTabLayout {
  const live = new Set(ids);
  const missing = new Set(live);
  let next = layout;
  for (const [windowId, window] of Object.entries(layout.windows)) {
    const tabs: WorkspaceTabGroup[] = [];
    let changed = false;
    let replacementId: string | undefined;
    for (const tab of window.tabs) {
      const remaining = survivingGroup(tab, live.has(tab.left), tab.right !== null && live.has(tab.right));
      changed ||= remaining !== tab;
      if (!remaining) continue;
      missing.delete(remaining.left);
      if (remaining.right !== null) missing.delete(remaining.right);
      tabs.push(remaining);
      if (tab.id === window.activeId) replacementId = remaining.id;
    }
    if (changed) next = withWindow(next, windowId, afterRemoval(window, tabs, replacementId));
  }
  if (missing.size === 0) return next;
  const main = next.windows[MAIN_WORKSPACE_WINDOW];
  const tabs = [...main.tabs, ...[...missing].map(singleWorkspaceTab)];
  return withWindow(next, MAIN_WORKSPACE_WINDOW, { tabs, activeId: main.activeId ?? tabs[0].id });
}

function updateGroup(
  layout: WorkspaceTabLayout, windowId: string, groupId: string,
  update: (tab: WorkspaceTabGroup) => WorkspaceTabGroup, select = false,
): WorkspaceTabLayout {
  const window = layout.windows[windowId];
  const tab = window?.tabs.find(item => item.id === groupId);
  if (!tab) return layout;
  const replacement = update(tab);
  const activeId = select ? replacement.id : window.activeId;
  if (replacement === tab && activeId === window.activeId) return layout;
  const tabs = replacement === tab ? window.tabs : window.tabs.map(item => item === tab ? replacement : item);
  return withWindow(layout, windowId, { tabs, activeId });
}

export function activateWorkspaceTab(layout: WorkspaceTabLayout, windowId: string, groupId: string): WorkspaceTabLayout {
  return updateGroup(layout, windowId, groupId, tab => tab, true);
}

/** beforeId identifies a slot in the target rail after the moving group is excluded. */
export function moveWorkspaceTab(layout: WorkspaceTabLayout, groupId: string, targetWindowId: string, beforeId: string | null): WorkspaceTabLayout {
  const owner = Object.entries(layout.windows).find(([, window]) => window.tabs.some(tab => tab.id === groupId));
  if (!owner) return layout;
  const [sourceId, source] = owner;
  const index = source.tabs.findIndex(item => item.id === groupId);
  const tab = source.tabs[index];
  const target = layout.windows[targetWindowId] ?? { tabs: [], activeId: null };
  if (beforeId !== null && !target.tabs.some(item => item.id === beforeId)) return layout;
  if (sourceId === targetWindowId && (beforeId === groupId || (source.tabs[index + 1]?.id ?? null) === beforeId)) {
    return activateWorkspaceTab(layout, sourceId, groupId);
  }
  const sourceTabs = source.tabs.filter(item => item !== tab);
  const next = sourceId === targetWindowId ? layout : withWindow(layout, sourceId, afterRemoval(source, sourceTabs));
  const targetTabs = sourceId === targetWindowId ? sourceTabs : [...target.tabs];
  const insertAt = beforeId === null ? targetTabs.length : targetTabs.findIndex(item => item.id === beforeId);
  targetTabs.splice(insertAt, 0, tab);
  return withWindow(next, targetWindowId, { tabs: targetTabs, activeId: tab.id });
}

/** Undo this drag while retaining other windows' edits and closures during an asynchronous drop. */
export function restoreDraggedWorkspaceTab(
  current: WorkspaceTabLayout, original: WorkspaceTabLayout, groupId: string,
  dragSelections: ReadonlyMap<string, string | null>,
) {
  const start = locateWorkspaceTab(original, groupId);
  const end = locateWorkspaceTab(current, groupId);
  if (!start || !end || end.tab.id !== groupId) return current;
  const targetId = current.windows[start.windowId] ? start.windowId : MAIN_WORKSPACE_WINDOW;
  const targetIds = new Set(current.windows[targetId].tabs.map(tab => tab.id));
  const oldTabs = original.windows[start.windowId].tabs;
  const index = oldTabs.indexOf(start.tab);
  const before = targetId === start.windowId ? oldTabs.slice(index + 1).find(tab => targetIds.has(tab.id)) : null;
  let restored = moveWorkspaceTab(current, groupId, targetId, before?.id ?? null);
  for (const [id, selectedByDrag] of dragSelections) {
    const live = current.windows[id];
    if (!live || (targetId !== start.windowId && id === targetId)) continue;
    const preferred = live.activeId === selectedByDrag ? original.windows[id]?.activeId : live.activeId;
    if (preferred) restored = activateWorkspaceTab(restored, id, preferred);
  }
  return restored;
}

/** Commit relative order only if the moved group ended in its original rail and passed a neighbour. */
export function completedWorkspaceTabOrder(before: WorkspaceTabLayout, after: WorkspaceTabLayout, windowId: string, groupId: string): string[] | null {
  const original = before.windows[windowId]?.tabs;
  const final = after.windows[windowId]?.tabs;
  if (!original || !final || original === final) return null;
  const oldIndex = original.findIndex(tab => tab.id === groupId);
  const newIndex = final.findIndex(tab => tab.id === groupId);
  if (oldIndex === -1 || newIndex === -1) return null;
  const oldPositions = new Map(original.map((tab, index) => [tab.id, index]));
  const passedNeighbour = final.some((tab, index) => {
    const previous = oldPositions.get(tab.id);
    return previous !== undefined && (previous < oldIndex) !== (index < newIndex);
  });
  return passedNeighbour ? final.flatMap(tab => tab.right === null ? [tab.left] : [tab.left, tab.right]) : null;
}

export function beginWorkspaceSplit(layout: WorkspaceTabLayout, windowId: string, groupId: string): WorkspaceTabLayout {
  return updateGroup(layout, windowId, groupId, tab => tab.split ? tab : { ...tab, split: true }, true);
}

export function focusWorkspacePane(layout: WorkspaceTabLayout, windowId: string, groupId: string, side: WorkspacePaneSide): WorkspaceTabLayout {
  return updateGroup(layout, windowId, groupId, tab => {
    if (tab.focus === side || (side === 'right' && tab.right === null)) return tab;
    return { ...tab, focus: side };
  }, true);
}

/** A tree-open while a split is active fills its right pane. Displaced content stays open. */
export function openWorkspaceContent(layout: WorkspaceTabLayout, windowId: string, contentId: string, mode?: 'focus-existing'): WorkspaceTabLayout {
  const window = layout.windows[windowId];
  if (!window) return layout;
  const active = window.tabs.find(tab => tab.id === window.activeId);
  const owner = locateWorkspaceTab(layout, contentId);
  if (!active?.split || owner?.tab === active || (owner && mode === 'focus-existing')) {
    if (owner) return focusWorkspacePane(layout, owner.windowId, owner.tab.id, owner.tab.left === contentId ? 'left' : 'right');
    const tab = singleWorkspaceTab(contentId);
    return withWindow(layout, windowId, { tabs: [...window.tabs, tab], activeId: tab.id });
  }

  let next = layout;
  if (owner) {
    const source = next.windows[owner.windowId];
    const remaining = survivingGroup(owner.tab, owner.tab.left !== contentId, owner.tab.right !== contentId);
    const tabs = source.tabs.flatMap(tab => tab !== owner.tab ? [tab] : remaining ? [remaining] : []);
    next = withWindow(next, owner.windowId, afterRemoval(source, tabs, source.activeId === owner.tab.id ? remaining?.id : undefined));
  }

  const tabs = next.windows[windowId].tabs.flatMap(tab => {
    if (tab !== active) return [tab];
    // After a swap the displaced right member can own the old group ID.
    const id = active.id === active.right ? active.left : active.id;
    const pair: WorkspaceTabGroup = { ...active, id, right: contentId, focus: 'right' };
    return active.right === null ? [pair] : [pair, singleWorkspaceTab(active.right)];
  });
  return withWindow(next, windowId, { tabs, activeId: active.id === active.right ? active.left : active.id });
}

// An archive or playlist can replace its own viewer while the opposite pane stays visible.
export function replaceWorkspaceContent(layout: WorkspaceTabLayout, windowId: string, previousId: string, contentId: string): WorkspaceTabLayout {
  const place = locateWorkspaceTab(layout, previousId);
  if (!place || place.windowId !== windowId || previousId === contentId) return openWorkspaceContent(layout, windowId, contentId);
  const existing = locateWorkspaceTab(layout, contentId);
  if (existing?.tab === place.tab) {
    // The canonical file owner deduplicates these two contents after the replacement.
    return focusWorkspacePane(layout, windowId, place.tab.id, place.tab.left === contentId ? 'left' : 'right');
  }
  const ids = Object.values(layout.windows).flatMap(win => win.tabs.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]));
  const next = existing ? reconcileWorkspaceTabs(layout, ids.filter(id => id !== contentId)) : layout;
  const win = next.windows[windowId];
  const tabs = win.tabs.map(tab => tab.id !== place.tab.id ? tab : {
    ...tab, id: tab.id === previousId ? contentId : tab.id,
    left: tab.left === previousId ? contentId : tab.left,
    right: tab.right === previousId ? contentId : tab.right,
  });
  const selected = tabs.find(tab => tab.left === contentId || tab.right === contentId)!;
  return withWindow(next, windowId, { tabs, activeId: selected.id });
}

export function swapWorkspaceSplit(layout: WorkspaceTabLayout, windowId: string, groupId: string): WorkspaceTabLayout {
  return updateGroup(layout, windowId, groupId, tab => tab.right === null ? tab : {
    ...tab, left: tab.right, right: tab.left, focus: tab.focus === 'left' ? 'right' : 'left',
  });
}

export function removeWorkspaceSplit(layout: WorkspaceTabLayout, windowId: string, groupId: string): WorkspaceTabLayout {
  const window = layout.windows[windowId];
  const group = window?.tabs.find(tab => tab.id === groupId);
  if (!group?.split) return layout;
  const tabs = window.tabs.flatMap(tab => tab !== group ? [tab] : [singleWorkspaceTab(tab.left), ...(tab.right === null ? [] : [singleWorkspaceTab(tab.right)])]);
  const activeId = window.activeId === group.id ? (group.focus === 'right' ? group.right : group.left) ?? group.left : window.activeId;
  return withWindow(layout, windowId, { tabs, activeId });
}

export function clampWorkspaceSplitRatio(ratio: number) {
  return Math.max(20, Math.min(80, ratio));
}

export function resizeWorkspaceSplit(layout: WorkspaceTabLayout, windowId: string, groupId: string, ratio: number): WorkspaceTabLayout {
  if (!Number.isFinite(ratio)) return layout;
  const bounded = clampWorkspaceSplitRatio(ratio);
  return updateGroup(layout, windowId, groupId, tab => !tab.split || bounded === tab.ratio ? tab : { ...tab, ratio: bounded });
}

export function removeWorkspaceWindow(layout: WorkspaceTabLayout, windowId: string): WorkspaceTabLayout {
  if (windowId === MAIN_WORKSPACE_WINDOW || !layout.windows[windowId]) return layout;
  const windows = { ...layout.windows };
  delete windows[windowId];
  return { windows };
}

export function focusedContent(tab: WorkspaceTabGroup) {
  return tab.focus === 'right' && tab.right ? tab.right : tab.left;
}
