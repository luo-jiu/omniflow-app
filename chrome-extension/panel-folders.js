import { changedFolder } from './panel-session.js';
import { action, byId, describe, element, icon, label, t } from './panel-dom.js';

const ids = ({ libraryId, parentId }) => ({ libraryId, parentId });
const matches = (a, b) => a?.libraryId === b?.libraryId && a?.parentId === b?.parentId;

export function createFolders(request, execute) {
  const library = byId('library');
  const tree = byId('tree');
  const pinned = byId('pinned');
  const recent = byId('recent-list');
  const moreLibraries = byId('more-libraries');
  let state = {};
  let libraryId;
  let nextLibrary;
  let generation = 0;

  function updatePin(row) {
    const pin = row.querySelector('.pin');
    const active = matches(row.destination, state.target);
    pin.setAttribute('aria-pressed', String(active));
    label(pin, t(active ? 'clearTarget' : 'setTarget') + ' · ' + describe(row.destination));
  }

  function destination(location, content) {
    const row = element('div', 'destination');
    row.dataset.destination = '';
    row.destination = location;
    row.title = describe(location);
    const save = action(t('save'), () => {
      if (state.pending) execute('save', { ...ids(location), id: state.pending.id });
    }, 'action save-here');
    label(save, t('saveHere') + ' · ' + describe(location));
    const pin = action('', () => {
      if (matches(location, state.target)) execute('clearTarget');
      else execute('target', ids(location));
    }, 'icon-button pin');
    pin.append(icon('pin'));
    row.append(content, save, pin);
    updatePin(row);
    return row;
  }

  function shortcut(location, fixed) {
    const details = element('div');
    const text = element('div', 'location');
    const parts = location.path.split('/').filter(Boolean);
    const name = fixed ? t('pinned') : parts.pop() || t('root');
    const path = fixed ? describe(location) : [location.libraryName, ...parts].join(' / ');
    if (!fixed) text.append(element('span', 'folder-icon'));
    text.append(details);
    details.append(element('strong', 'ellipsis', name), element('p', fixed ? 'crumb' : 'crumb ellipsis', path));
    return destination(location, text);
  }

  // As in DirectorySidebar, only expanded branches take part in the indent budget.
  function updateDepth() {
    let depth = 0;
    for (const list of tree.querySelectorAll('ul:not([hidden])')) {
      if (!list.closest('[hidden]') && list.querySelector('.folder-name')) {
        depth = Math.max(depth, Number(list.dataset.depth));
      }
    }
    tree.style.setProperty('--visible-depth', depth);
  }

  function folder(location, name, childDepth, initialPage) {
    const item = element('li');
    const children = element('ul');
    children.dataset.depth = String(childDepth);
    children.style.setProperty('--depth', childDepth);
    children.hidden = !initialPage;
    function expand(open) {
      children.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      if (open && !children.childElementCount && !children.dataset.loaded) load(children, ids(location));
      updateDepth();
    }
    const toggle = action('', () => {
      tree.querySelector('[aria-current]')?.removeAttribute('aria-current');
      toggle.setAttribute('aria-current', 'true');
      expand(children.hidden);
    }, 'folder-name');
    toggle.setAttribute('aria-expanded', String(!children.hidden));
    const title = element('span', 'ellipsis', name);
    if (initialPage) {
      toggle.classList.add('tree-heading');
      toggle.append(title, icon('next'));
    } else {
      const chevron = element('span', 'tree-chevron');
      chevron.append(icon('tree-chevron'));
      toggle.append(chevron, element('span', 'folder-icon'), title);
    }
    label(toggle, describe(location));
    const row = destination(location, toggle);
    row.previewFolder = () => {
      if (!row.isConnected || row.closest('[hidden]') || !children.hidden) return;
      expand(true);
      return () => { if (row.isConnected) expand(false); };
    };
    item.append(row, children);
    if (initialPage) appendPage(children, initialPage);
    return item;
  }

  function appendPage(list, page) {
    const { location, folders, next } = page;
    list.dataset.loaded = 'true';
    const depth = Number(list.dataset.depth);
    for (const child of folders) {
      const path = location.path.replace(/\/$/, '') + '/' + child.name;
      list.append(folder({ ...location, parentId: child.id, path }, child.name, depth + 1));
    }
    if (next !== undefined && next !== null) {
      const more = element('li');
      more.append(action(t('more'), () => load(list, { ...ids(location), cursor: next }, more)));
      list.append(more);
    } else if (!list.childElementCount) {
      if (!depth) list.append(element('li', 'message', t('empty')));
      else list.previousElementSibling.querySelector('.folder-name').setAttribute('aria-description', t('empty'));
    }
  }

  // Replacing a tree invalidates all of its outstanding pages, even on a same-library reload.
  async function load(list, query, replace) {
    const row = element('li', 'message', t('loading'));
    const moveFocus = replace?.contains(document.activeElement);
    if (replace) replace.replaceWith(row);
    else list.append(row);
    const result = await request('folders', query);
    if (!row.isConnected) return;
    if (!result.ok || result.location?.libraryId !== query.libraryId ||
      (query.parentId !== undefined && result.location.parentId !== query.parentId)) {
      row.classList.add('error');
      row.textContent = t(result.error || 'targetInvalid');
      const retry = action(t('tryAgain'), () => load(list, query, row));
      row.append(retry);
      if (moveFocus && document.activeElement === document.body) retry.focus();
      return;
    }
    const index = list.childElementCount - 1;
    row.remove();
    if (list === tree) tree.append(folder(result.location, t('root'), 0, result));
    else appendPage(list, result);
    updateDepth();
    if (moveFocus && document.activeElement === document.body) list.children[index]?.querySelector('button')?.focus();
  }

  function browse(id) {
    libraryId = id;
    library.value = id ? String(id) : '';
    tree.replaceChildren();
    if (id) load(tree, { libraryId: id });
  }

  function addLibrary(id, name) {
    if (!Array.from(library.options).some(option => option.value === String(id))) {
      library.add(new Option(name, String(id)));
    }
  }

  async function libraries(cursor) {
    const started = ++generation;
    library.disabled = true;
    moreLibraries.hidden = true;
    const result = await request('libraries', cursor === undefined ? {} : { cursor });
    if (started !== generation) return;
    library.disabled = false;
    if (!result.ok) {
      const error = element('li', 'message error', t(result.error));
      error.append(action(t('tryAgain'), () => { error.remove(); libraries(cursor); }));
      tree.prepend(error);
      return;
    }
    for (const entry of result.libraries) addLibrary(entry.id, entry.name);
    nextLibrary = result.next;
    moreLibraries.hidden = nextLibrary == null;
    if (library.options.length === 1 && nextLibrary == null) {
      tree.replaceChildren(element('li', 'message', t('noLibraries')));
    }
  }

  function reset() {
    generation++;
    library.replaceChildren(new Option(t('chooseLibrary'), ''));
    library.options[0].disabled = true;
    moreLibraries.hidden = true;
    browse(null);
  }

  function update(snapshot) {
    const previous = state;
    state = snapshot;
    const changed = state.connectionId !== previous.connectionId;
    if (changed) {
      reset();
      if (state.connected) libraries();
    }
    // Reconcile renamed/moved targets only. Progress updates never re-fetch the directory tree.
    const renamed = changedFolder(previous, state, libraryId);
    if (renamed) {
      library.selectedOptions[0].textContent = renamed.libraryName;
      browse(libraryId);
    }
    if (changed || JSON.stringify(state.target) !== JSON.stringify(previous.target)) {
      pinned.hidden = !state.target;
      pinned.replaceChildren();
      if (state.target) {
        pinned.append(shortcut(state.target, true));
        if (state.target.libraryId !== libraryId) {
          addLibrary(state.target.libraryId, state.target.libraryName);
          browse(state.target.libraryId);
        }
      }
      tree.querySelectorAll('[data-destination]').forEach(updatePin);
      recent.querySelectorAll('[data-destination]').forEach(updatePin);
    }
    if (changed || JSON.stringify(state.recent) !== JSON.stringify(previous.recent)) {
      byId('recent').hidden = !state.recent?.length;
      recent.replaceChildren();
      for (const location of state.recent ?? []) {
        const item = element('li');
        item.append(shortcut(location, false));
        recent.append(item);
      }
    }
  }

  library.addEventListener('change', async () => {
    const next = Number(library.value);
    if (!next || next === libraryId) return;
    if (document.body.classList.contains('waiting')) {
      library.value = libraryId ? String(libraryId) : '';
      return;
    }
    const connectionId = state.connectionId;
    if (state.target && state.target.libraryId !== next) {
      library.value = libraryId ? String(libraryId) : '';
      if (!await execute('clearTarget') || state.connectionId !== connectionId) return;
    }
    browse(next);
  });
  byId('clear-recent').addEventListener('click', () => execute('clearRecent'));
  byId('reload').addEventListener('click', () => {
    if (libraryId) browse(libraryId);
    else { reset(); libraries(); }
  });
  moreLibraries.addEventListener('click', () => libraries(nextLibrary));
  tree.addEventListener('keydown', event => {
    const current = event.target.closest('.folder-name');
    if (!current || event.altKey || event.ctrlKey || event.metaKey) return;
    const visible = Array.from(tree.querySelectorAll('.folder-name')).filter(node => !node.closest('[hidden]'));
    const index = visible.indexOf(current);
    const expanded = current.getAttribute('aria-expanded') === 'true';
    switch (event.key) {
      case 'ArrowUp': visible[index - 1]?.focus(); break;
      case 'ArrowDown': visible[index + 1]?.focus(); break;
      case 'Home': visible[0]?.focus(); break;
      case 'End': visible.at(-1)?.focus(); break;
      case 'ArrowRight':
        if (expanded) current.closest('li').querySelector('ul')?.querySelector('.folder-name')?.focus();
        else current.click();
        break;
      case 'ArrowLeft':
        if (expanded) current.click();
        else current.closest('ul').closest('li')?.querySelector('.folder-name')?.focus();
        break;
      default: return;
    }
    event.preventDefault();
  });
  return { update };
}
