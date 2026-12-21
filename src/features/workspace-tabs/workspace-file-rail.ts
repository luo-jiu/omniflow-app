export function measureFileRail(root: HTMLElement, x = 0) {
  const rail = root.querySelector<HTMLElement>('[data-workspace-tab-rail=""]');
  const toolbar = root.querySelector<HTMLElement>('.primary-content-toolbar');
  const box = (rail ?? toolbar)?.getBoundingClientRect();
  if (!box) return null;
  const y = rail ? box.top : box.bottom;
  const tabs = rail?.querySelectorAll<HTMLElement>('[data-workspace-tab-id]') ?? [];
  for (const tab of tabs) {
    const rect = tab.getBoundingClientRect();
    if (x < rect.left + rect.width / 2)
      return { x: box.left, y, width: box.width, height: rail ? box.height : 34,
        insertX: Math.max(box.left, rect.left), before: tab.dataset.workspaceTabId ?? null };
  }
  return { x: box.left, y, width: box.width, height: rail ? box.height : 34,
    insertX: tabs.length ? Math.min(box.right - 2, tabs[tabs.length - 1].getBoundingClientRect().right) : box.left + 3, before: null };
}
