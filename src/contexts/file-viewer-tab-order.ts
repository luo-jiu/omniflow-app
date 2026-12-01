/** Reorder only the listed open files. Files in other windows keep their slots. */
export function orderFileTabs<T extends { id: string }>(tabs: T[], contentIds: readonly string[]): T[] {
  const byId = new Map(tabs.map(tab => [tab.id, tab]));
  const ordered: T[] = [];
  for (const id of new Set(contentIds)) {
    const tab = byId.get(id);
    if (tab) ordered.push(tab);
  }
  const members = new Set(ordered.map(tab => tab.id));
  let nextIndex = 0;
  const next = tabs.map(tab => members.has(tab.id) ? ordered[nextIndex++] : tab);
  return next.some((tab, index) => tab !== tabs[index]) ? next : tabs;
}
