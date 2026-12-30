import { action, byId, describe, element, icon, label, t } from './panel-dom.js';
import { fileRow, folderIcon } from './panel-nodes.js';

function bindNavigation(tree) {
  tree.addEventListener('click', event => {
    const current = event.target.closest('.node-name');
    if (!current) return;
    tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
    current.setAttribute('aria-current', 'true');
  });
  tree.addEventListener('keydown', event => {
    const current = event.target.closest('.node-name');
    if (!current || event.altKey || event.ctrlKey || event.metaKey || !/^(?:Arrow|Home|End)/.test(event.key)) return;
    const expanded = current.getAttribute('aria-expanded');
    const visible = Array.from(tree.querySelectorAll('.node-name')).filter(node => !node.closest('[hidden]'));
    const index = visible.indexOf(current);
    switch (event.key) {
      case 'ArrowUp': visible[index - 1]?.focus(); break;
      case 'ArrowDown': visible[index + 1]?.focus(); break;
      case 'Home': visible[0]?.focus(); break;
      case 'End': visible.at(-1)?.focus(); break;
      case 'ArrowRight':
        if (expanded === 'false') current.click();
        else if (expanded) current.closest('li').querySelector('ul')?.querySelector('.node-name')?.focus();
        break;
      case 'ArrowLeft':
        if (expanded === 'true') current.click();
        else current.closest('ul').closest('li')?.querySelector('.folder-name')?.focus();
        break;
      default: return;
    }
    event.preventDefault();
  });
}

export function createTree(request, destination, setRoot) {
  const tree = byId('tree');
  bindNavigation(tree);
  const branches = new WeakMap();

  function updateDepth() {
    let depth = 0;
    for (const list of tree.querySelectorAll('ul:not([hidden])')) {
      if (!list.closest('[hidden]') && list.querySelector('.node-name')) {
        depth = Math.max(depth, Number(list.dataset.depth));
      }
    }
    tree.style.setProperty('--visible-depth', depth);
  }

  function folder(item, entry, parent, depth, theme) {
    const path = parent.path.replace(/\/$/, '') + '/' + entry.name;
    const location = { ...parent, parentId: entry.id, path };
    const children = element('ul');
    children.dataset.depth = String(depth);
    children.dataset.parent = String(entry.id);
    children.style.setProperty('--depth', depth);
    children.hidden = true;
    const branch = createBranch(children, { libraryId: parent.libraryId, parentId: entry.id });
    const toggle = action('', () => expand(children.hidden), 'node-name folder-name');
    const chevron = element('span', 'tree-chevron');
    chevron.append(icon('tree-chevron'));
    const closed = folderIcon(entry.icon, theme);
    const open = folderIcon(entry.icon, theme, true);
    toggle.append(chevron, closed, element('span', 'ellipsis', entry.name));
    toggle.setAttribute('aria-expanded', 'false');
    label(toggle, describe(location));
    function expand(show) {
      children.hidden = !show;
      toggle.setAttribute('aria-expanded', String(show));
      if (show) {
        closed.replaceWith(open);
        branch.open();
      } else open.replaceWith(closed);
      updateDepth();
    }
    const row = element('div', 'tree-row');
    row.append(toggle);
    destination(row, location);
    row.previewFolder = () => {
      if (!row.isConnected || row.closest('[hidden]') || !children.hidden) return;
      expand(true);
      return () => { if (row.isConnected) expand(false); };
    };
    item.append(row, children);
  }

  // Keep the branch in place while a page is in flight. No visible loading row,
  // and a late reply never opens a collapsed branch or repopulates a replaced tree.
  function createBranch(list, query) {
    let tail;
    let reading = false;
    let dirty = false;
    function open() {
      if (!tail && !reading) void load();
    }
    function refresh() {
      if (reading) dirty = true;
      // Children are ordered by ID. A new file can only affect the final page.
      else if (tail && !tail.more) void load(tail.cursor, undefined, tail.start);
    }
    const branch = { open, refresh };
    branches.set(list, branch);

    function trimAfter(count) {
      while (list.childElementCount > count) list.lastElementChild.remove();
    }

    async function load(cursor, control, start = 0) {
      if (reading) return;
      reading = true;
      list.setAttribute('aria-busy', 'true');
      const moveFocus = control?.contains(document.activeElement);
      if (control) control.querySelector('button').disabled = true;
      const page = await request('folders', { ...query, cursor });
      if (!list.isConnected || branches.get(list) !== branch) return;
      reading = false;
      list.removeAttribute('aria-busy');
      control?.remove();
      const { location, iconTheme, next } = page;
      if (!page.ok || location?.libraryId !== query.libraryId ||
        (query.parentId !== undefined && location.parentId !== query.parentId) ||
        (cursor && list.dataset.parent !== String(location.parentId))) {
        if (list === tree && !cursor) setRoot(null);
        trimAfter(start);
        if (!cursor) tail = undefined;
        const retry = element('li', 'message error', t(page.error || 'targetInvalid'));
        retry.append(action(t('tryAgain'), () => load(cursor, retry, start)));
        list.append(retry);
        if (moveFocus && document.activeElement === document.body) retry.querySelector('button').focus();
        return;
      }
      list.dataset.parent = String(location.parentId);
      const depth = Number(list.dataset.depth || 0);
      const fragment = document.createDocumentFragment();
      const entries = page.entries ?? page.folders.map(({ id, name }) => ({ type: 'dir', id, name }));
      // Keep the unchanged prefix in place, including expanded descendants,
      // keyboard focus and any outstanding reads, when a save appends a file.
      const scope = JSON.stringify([iconTheme, location]);
      let kept = 0;
      if (tail?.scope === scope && tail.cursor === cursor) {
        while (kept < entries.length && JSON.stringify(tail.entries[kept]) === JSON.stringify(entries[kept])) kept++;
      }
      if (list === tree && !cursor && tail?.scope !== scope) setRoot(location);
      tail = { cursor, start, more: !!next, scope, entries };
      trimAfter(start + kept);
      for (const entry of entries.slice(kept)) {
        const item = element('li');
        if (entry.type === 'dir') folder(item, entry, location, depth + 1, iconTheme);
        else item.append(fileRow(entry, iconTheme));
        fragment.append(item);
      }
      if (next) {
        const more = element('li');
        more.append(action(t('more'), () => load(next, more, start + entries.length)));
        fragment.append(more);
      }
      list.append(fragment);
      updateDepth();
      if (moveFocus && document.activeElement === document.body) list.children[start]?.querySelector('.node-name, button')?.focus();
      if (dirty) { dirty = false; refresh(); }
    }
    return branch;
  }

  function browse(libraryId) {
    branches.delete(tree);
    tree.replaceChildren();
    tree.removeAttribute('aria-busy');
    delete tree.dataset.parent;
    setRoot(null);
    if (libraryId) createBranch(tree, { libraryId }).open();
  }

  function changed(parentId) {
    const list = tree.dataset.parent === String(parentId) ? tree : tree.querySelector('ul[data-parent="' + parentId + '"]');
    if (list) branches.get(list)?.refresh();
  }

  return { browse, changed };
}
