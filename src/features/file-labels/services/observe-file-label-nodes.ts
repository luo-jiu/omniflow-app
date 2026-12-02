const ATTRIBUTE = 'data-file-label-node-id';
const SELECTOR = `[${ATTRIBUTE}]`;

export function observeFileLabelNodes(root: HTMLElement, onChange: (ids: readonly number[]) => void) {
  const host = root.ownerDocument.defaultView;
  if (!host?.IntersectionObserver) return;
  const nearby = new Map<HTMLElement, number>();
  let observing = true;
  const publish = () => onChange([...new Set(nearby.values())]);

  function updateNearby(row: HTMLElement, isNear: boolean) {
    const id = Number(row.dataset.fileLabelNodeId);
    if (!isNear || !root.contains(row) || !Number.isSafeInteger(id) || id <= 0) return nearby.delete(row);
    if (nearby.get(row) === id) return false;
    nearby.set(row, id);
    return true;
  }

  const observer = new host.IntersectionObserver(entries => {
    if (!observing) return;
    let changed = false;
    for (const entry of entries) {
      if (updateNearby(entry.target as HTMLElement, entry.isIntersecting)) changed = true;
    }
    if (changed) publish();
  }, { root, rootMargin: '160px 0px' });

  // Rows may be replaced after tree animations or reused with a different page ID.
  const mutations = new host.MutationObserver(records => {
    const candidates = new Set<HTMLElement>();
    const add = (node: Node) => {
      if (!(node instanceof host.HTMLElement)) return;
      if (node.matches(SELECTOR)) candidates.add(node);
      else node.querySelectorAll<HTMLElement>(SELECTOR).forEach(row => candidates.add(row));
    };
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.target instanceof host.HTMLElement) candidates.add(record.target);
        continue;
      }
      if (record.target instanceof host.Element && record.target.closest(SELECTOR)) continue;
      record.removedNodes.forEach(add);
      record.addedNodes.forEach(add);
    }
    let changed = false;
    for (const row of candidates) {
      const attached = root.contains(row) && row.matches(SELECTOR);
      if (attached) observer.observe(row);
      else observer.unobserve(row);
      if (updateNearby(row, attached && nearby.has(row))) changed = true;
    }
    if (changed) publish();
  });
  mutations.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: [ATTRIBUTE] });
  root.querySelectorAll<HTMLElement>(SELECTOR).forEach(row => observer.observe(row));
  return () => {
    observing = false;
    mutations.disconnect();
    observer.disconnect();
  };
}
