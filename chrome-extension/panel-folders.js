import { changedFolder } from './panel-session.js';
import { action, byId, describe, element, label, t } from './panel-dom.js';
import { createTree } from './panel-tree.js';

const ids = ({ libraryId, parentId }) => ({ libraryId, parentId });
const matches = (a, b) => a?.libraryId === b?.libraryId && a?.parentId === b?.parentId;

export function createFolders(request, execute) {
  const library = byId('library');
  const root = byId('library-target');
  const moreLibraries = byId('more-libraries');
  const menu = byId('destination-menu');
  const tree = createTree(request, destination, location => destination(root, location));
  let state = {};
  let libraryId;
  let nextLibrary;
  let generation = 0;

  function destination(row, location) {
    row.querySelector('.save-here')?.remove();
    row.destination = location;
    row.toggleAttribute('data-destination', !!location);
    if (!location) return;
    const save = action(t('save'), () => {
      if (state.pending) execute('save', { ...ids(location), id: state.pending.id });
    }, 'action save-here');
    label(save, t('saveHere') + ' · ' + describe(location));
    row.append(save);
  }

  // Quick-save is an explicit folder command. Hover and file rows have no actions.
  function openMenu(event) {
    const row = event.target.closest('[data-destination]');
    if (!row) return;
    event.preventDefault();
    const location = row.destination;
    const target = state.target;
    const selected = matches(location, target);
    const command = clear => action(t(clear ? 'clearTarget' : 'setTarget'), () => {
      menu.hidePopover();
      if (!row.isConnected || row.destination !== location || (clear && !matches(state.target, target))) return;
      if (clear) execute('clearTarget');
      else execute('target', ids(location));
    });
    menu.replaceChildren(command(selected));
    if (row === root && target && !selected) menu.append(command(true));
    menu.showPopover();
    const rect = row.getBoundingClientRect();
    const x = event.clientX || rect.left + 16;
    const y = event.clientY || rect.bottom;
    menu.style.left = Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4)) + 'px';
    menu.firstElementChild.focus({ preventScroll: true });
  }
  byId('workspace').addEventListener('contextmenu', openMenu);
  byId('workspace').addEventListener('keydown', event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) openMenu(event);
  });
  // On macOS the context menu opens on pointerdown. An auto popover would
  // immediately dismiss itself on the matching pointerup outside the menu.
  const closeMenu = () => { if (menu.matches(':popover-open')) menu.hidePopover(); };
  menu.addEventListener('keydown', event => { if (event.key === 'Escape') closeMenu(); });
  menu.addEventListener('focusout', event => { if (!menu.contains(event.relatedTarget)) closeMenu(); });
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) closeMenu(); });
  byId('workspace').addEventListener('scroll', closeMenu, true);
  window.addEventListener('blur', closeMenu);

  // Only show suggested destinations while choosing where to save a pending image.
  function showShortcuts() {
    const recent = byId('recent-list');
    const locations = state.pending ? [...state.recent] : [];
    if (state.pending && state.target && !locations.some(item => matches(item, state.target))) {
      locations.unshift(state.target);
    }
    byId('recent').hidden = !locations.length;
    byId('clear-recent').hidden = !state.recent.length;
    recent.replaceChildren();
    for (const location of locations) {
      const row = element('li', 'location');
      const path = describe(location);
      const title = matches(location, state.target) ? t('pinned') + ' · ' + path : path;
      const name = element('span', 'ellipsis', title);
      name.title = title;
      row.append(name);
      destination(row, location);
      recent.append(row);
    }
  }

  function browse(id) {
    closeMenu();
    libraryId = id;
    library.value = id ? String(id) : '';
    tree.browse(id);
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
      byId('tree').prepend(error);
      return;
    }
    for (const entry of result.libraries) addLibrary(entry.id, entry.name);
    nextLibrary = result.next;
    moreLibraries.hidden = nextLibrary == null;
    if (library.options.length === 1 && nextLibrary == null) {
      byId('tree').replaceChildren(element('li', 'message', t('noLibraries')));
    }
  }

  function reset() {
    generation++;
    library.replaceChildren(new Option(t('chooseLibrary'), ''));
    library.options[0].disabled = true;
    moreLibraries.hidden = true;
    browse(null);
  }

  function reload() {
    if (libraryId) browse(libraryId);
    else { reset(); void libraries(); }
  }

  function update(snapshot) {
    const previous = state;
    state = snapshot;
    const changed = state.connectionId !== previous.connectionId;
    if (changed) {
      reset();
      if (state.connected) void libraries();
    }
    const renamed = changedFolder(previous, state, libraryId);
    if (renamed) {
      library.selectedOptions[0].textContent = renamed.libraryName;
      browse(libraryId);
    }
    const targetChanged = JSON.stringify(state.target) !== JSON.stringify(previous.target);
    if ((changed || targetChanged) && state.target && state.target.libraryId !== libraryId) {
      addLibrary(state.target.libraryId, state.target.libraryName);
      browse(state.target.libraryId);
    }
    if (changed || targetChanged || state.pending?.id !== previous.pending?.id ||
        JSON.stringify(state.recent) !== JSON.stringify(previous.recent)) showShortcuts();

    // A confirmed save invalidates only its parent. Never insert a receipt as a tree entry.
    if (changed || !libraryId || renamed) return;
    const saved = new Set(previous.tasks.filter(task => task.state === 'saved').map(task => task.requestId));
    const parents = new Set(state.tasks.filter(task => task.libraryId === libraryId && task.state === 'saved'
      && !saved.has(task.requestId)).map(task => task.parentId));
    for (const parentId of parents) tree.changed(parentId);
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
  moreLibraries.addEventListener('click', () => libraries(nextLibrary));
  return { update, reload };
}
