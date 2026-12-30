import { describe, expect, it } from 'vitest';
import { completedWorkspaceTabOrder, activateWorkspaceTab, beginWorkspaceSplit, createWorkspaceTabLayout, focusWorkspacePane, getWorkspaceSplitState, locateWorkspaceTab, moveWorkspaceTab, openWorkspaceContent, reconcileWorkspaceTabs, replaceWorkspaceContent, removeWorkspaceSplit, removeWorkspaceWindow, resizeWorkspaceSplit, restoreDraggedWorkspaceTab, swapWorkspaceSplit, visibleWorkspaceContentIds } from './layout';

const initial = () => createWorkspaceTabLayout(['comic', 'note', 'gallery'], 'gallery');

describe('workspace tab placement', () => {
  it('focuses a reader in its original window and pane when reopened from a split archive', () => {
    const reader = moveWorkspaceTab(initial(), 'comic', 'aux', null);
    const split = openWorkspaceContent(beginWorkspaceSplit(reader, 'aux', 'comic'), 'aux', 'book');
    const archive = openWorkspaceContent(beginWorkspaceSplit(split, 'main', 'gallery'), 'main', 'other');
    const switched = openWorkspaceContent(archive, 'main', 'comic', 'focus-existing');
    expect(switched.windows.main).toEqual(archive.windows.main);
    expect(switched.windows.aux.tabs[0]).toMatchObject({ left: 'comic', right: 'book', focus: 'left' });
    const next = openWorkspaceContent(switched, 'main', 'new', 'focus-existing');
    expect(locateWorkspaceTab(next, 'new')?.tab).toMatchObject({ left: 'gallery', right: 'new' });
  });

  it('protects both active panes and each auxiliary selection, including under a hidden main rail', () => {
    const group = beginWorkspaceSplit(initial(), 'main', 'gallery');
    const pair = openWorkspaceContent(group, 'main', 'image');
    const layout = moveWorkspaceTab(pair, 'note', 'second-window', null);
    expect(visibleWorkspaceContentIds(layout, true)).toEqual(new Set(['gallery', 'image', 'note']));
    expect(visibleWorkspaceContentIds(layout, false)).toEqual(new Set(['note']));
    expect(visibleWorkspaceContentIds(createWorkspaceTabLayout(), true).size).toBe(0);
  });

  it('returns a rejected drag to the main window when its original window closed, keeping another split', () => {
    let original = moveWorkspaceTab(initial(), 'comic', 'source', null);
    original = moveWorkspaceTab(original, 'gallery', 'source', null);
    let pending = moveWorkspaceTab(original, 'comic', 'carrier', null);
    pending = removeWorkspaceWindow(pending, 'source');
    pending = beginWorkspaceSplit(pending, 'main', 'note');
    const restored = restoreDraggedWorkspaceTab(pending, original, 'comic', new Map([['source', 'gallery'], ['carrier', 'comic']]));
    expect(restored.windows.source).toBeUndefined();
    expect(restored.windows.main.tabs.map(tab => tab.id)).toEqual(['note', 'comic']);
    expect(restored.windows.main.tabs[0].split).toBe(true);
    expect(restored.windows.main.activeId).toBe('comic');
    expect(restored.windows.carrier.tabs).toEqual([]);
  });
  it('restores the original slot and respects a fresh selection made during the handoff', () => {
    const original = initial();
    let pending = moveWorkspaceTab(original, 'note', 'carrier', null);
    pending = activateWorkspaceTab(pending, 'main', 'comic');
    const restored = restoreDraggedWorkspaceTab(pending, original, 'note', new Map([['main', 'gallery'], ['carrier', 'note']]));
    expect(restored.windows.main.tabs.map(tab => tab.id)).toEqual(['comic', 'note', 'gallery']);
    expect(restored.windows.main.activeId).toBe('comic');
  });

  it('keeps selection and order per window, including when the main window is emptied', () => {
    const layout = moveWorkspaceTab(initial(), 'gallery', 'aux', null);
    expect(layout.windows.main).toMatchObject({ activeId: 'note' });
    expect(layout.windows.aux).toMatchObject({ activeId: 'gallery' });
    const another = moveWorkspaceTab(layout, 'note', 'aux', 'gallery');
    expect(another.windows.aux.tabs.map(tab => tab.id)).toEqual(['note', 'gallery']);
    expect(moveWorkspaceTab(another, 'note', 'aux', 'gallery')).toBe(another);
    const dock = moveWorkspaceTab(another, 'note', 'main', 'comic');
    expect(dock.windows.main.tabs.map(tab => tab.id)).toEqual(['note', 'comic']);
    expect(dock.windows.aux.activeId).toBe('gallery');
    const empty = moveWorkspaceTab(moveWorkspaceTab(dock, 'note', 'aux', null), 'comic', 'aux', null);
    expect(empty.windows.main).toEqual({ activeId: null, tabs: [] });
    expect(removeWorkspaceWindow(empty, 'main')).toBe(empty);
    expect(moveWorkspaceTab(layout, 'note', 'aux', 'stale')).toBe(layout);
  });

  it('keeps complete snapshots intact for cancelling a repeated gesture', () => {
    const saved = initial();
    const transfer = moveWorkspaceTab(saved, 'note', 'aux', null);
    const dock = moveWorkspaceTab(transfer, 'note', 'main', 'comic');
    const transferAgain = moveWorkspaceTab(dock, 'note', 'aux', null);
    expect(transferAgain.windows.main.tabs.map(tab => tab.id)).toEqual(['comic', 'gallery']);
    expect(saved).toEqual(initial());
    expect(reconcileWorkspaceTabs(dock, ['note','gallery','comic'])).toBe(dock);
    const reconciled = reconcileWorkspaceTabs(dock, ['note','gallery','comic','new']);
    expect(reconciled.windows.main.activeId).toBe('note');
    expect(reconciled.windows.main.tabs.at(-1)?.id).toBe('new');
  });

  it('selects the nearest surviving neighbour when other earlier pages are closed together', () => {
    const layout = createWorkspaceTabLayout(['a', 'b', 'c', 'd', 'e'], 'c');
    expect(reconcileWorkspaceTabs(layout, ['b', 'd', 'e']).windows.main.activeId).toBe('d');
  });

  it('reuses a content located in a different window for an ordinary open', () => {
    const moved = moveWorkspaceTab(initial(), 'comic', 'aux', null);
    const activated = openWorkspaceContent(moved, 'main', 'comic');
    expect(activated).toBe(moved);
    expect(locateWorkspaceTab(activated, 'comic')?.windowId).toBe('aux');
  });
});

describe('workspace splits', () => {
  it('pairs the pending page and carries both instances and focus when moving or swapping', () => {
    let state = beginWorkspaceSplit(initial(), 'main', 'comic');
    expect(getWorkspaceSplitState(state.windows.main.tabs[0])).toBe('pending');
    state = openWorkspaceContent(state, 'main', 'note');
    expect(state.windows.main.tabs.map(tab => tab.id)).toEqual(['comic', 'gallery']);
    expect(state.windows.main.tabs[0]).toMatchObject({ right: 'note', focus: 'right' });
    state = resizeWorkspaceSplit(state, 'main', 'comic', 66.125);
    state = moveWorkspaceTab(state, 'comic', 'aux', null);
    state = swapWorkspaceSplit(state, 'aux', 'comic');
    expect(state.windows.aux.tabs[0]).toMatchObject({ left: 'note', right: 'comic', focus: 'left', ratio: 66.125 });
    expect(state.windows.main.activeId).toBe('gallery');
    state = removeWorkspaceSplit(state, 'aux', 'comic');
    expect(state.windows.aux.tabs.map(tab => tab.left)).toEqual(['note', 'comic']);
    expect(state.windows.aux.activeId).toBe('note');
  });

  it('replaces a right member after swapping without a duplicate group id or losing the displaced page', () => {
    let state = beginWorkspaceSplit(initial(), 'main', 'comic');
    state = swapWorkspaceSplit(openWorkspaceContent(state, 'main', 'note'), 'main', 'comic');
    state = openWorkspaceContent(state, 'main', 'gallery');
    expect(state.windows.main.tabs).toMatchObject([{ id: 'note', left: 'note', right: 'gallery' }, { id: 'comic', left: 'comic' }]);
    expect(state.windows.main.activeId).toBe('note');
  });

  it('fills from another window pair without consuming its partner, and focuses an existing side', () => {
    let state = moveWorkspaceTab(initial(), 'comic', 'aux', null);
    state = beginWorkspaceSplit(state, 'aux', 'comic');
    state = openWorkspaceContent(state, 'aux', 'other');
    state = beginWorkspaceSplit(state, 'main', 'note');
    state = openWorkspaceContent(state, 'main', 'comic');
    expect(state.windows.aux).toMatchObject({ activeId: 'other', tabs: [{ left: 'other', split: false }] });
    expect(state.windows.main.tabs[0]).toMatchObject({ left: 'note', right: 'comic' });
    state = openWorkspaceContent(state, 'main', 'note');
    expect(state.windows.main.tabs[0].focus).toBe('left');
    state = activateWorkspaceTab(state, 'main', 'gallery');
    expect(locateWorkspaceTab(state, 'comic')?.tab.id).toBe('note');
    expect(focusWorkspacePane(state, 'main', 'note', 'right').windows.main.activeId).toBe('note');
  });

  it('reconciles externally closed members without losing the other side, order or selection', () => {
    let state = beginWorkspaceSplit(initial(), 'main', 'comic');
    state = openWorkspaceContent(state, 'main', 'note');
    const afterLeft = reconcileWorkspaceTabs(state, ['note','gallery']);
    expect(afterLeft.windows.main).toMatchObject({ activeId: 'note', tabs: [{ id: 'note', split: false }, { id: 'gallery' }] });
    const afterRight = reconcileWorkspaceTabs(state, ['comic','gallery']);
    expect(afterRight.windows.main).toMatchObject({ activeId: 'comic', tabs: [{ id: 'comic', split: false }, { id: 'gallery' }] });
    const afterBoth = reconcileWorkspaceTabs(state, ['gallery']);
    expect(afterBoth.windows.main.activeId).toBe('gallery');
  });
});

it('keeps the opposite split pane and window when a playlist replaces its current resource', () => {
  let layout = createWorkspaceTabLayout(['first', 'notes', 'next']);
  layout = beginWorkspaceSplit(layout, 'main', 'first');
  layout = openWorkspaceContent(layout, 'main', 'notes');
  layout = moveWorkspaceTab(layout, 'first', 'aux', null);
  layout = replaceWorkspaceContent(layout, 'aux', 'first', 'next');
  layout = reconcileWorkspaceTabs(layout, ['notes', 'next']);
  expect(layout.windows.aux.tabs).toMatchObject([{ id: 'next', left: 'next', right: 'notes', split: true }]);
  expect(layout.windows.main.tabs).toEqual([]);
});

it('commits completed rail ordering while keeping cross-window placement and split metadata transient', () => {
  const initial = createWorkspaceTabLayout(['a', 'b', 'c', 'd']);
  const pair = openWorkspaceContent(beginWorkspaceSplit(initial, 'main', 'a'), 'main', 'b');
  const away = moveWorkspaceTab(pair, 'a', 'aux', null);
  expect(completedWorkspaceTabOrder(pair, away, 'main', 'a')).toBeNull();
  const restored = moveWorkspaceTab(away, 'a', 'main', 'c');
  expect(completedWorkspaceTabOrder(pair, restored, 'main', 'a')).toBeNull();
  const reordered = moveWorkspaceTab(away, 'a', 'main', 'd');
  expect(completedWorkspaceTabOrder(pair, reordered, 'main', 'a')).toEqual(['c', 'a', 'b', 'd']);
  const changedElsewhere = reconcileWorkspaceTabs(initial, ['a', 'c', 'd', 'new']);
  expect(completedWorkspaceTabOrder(initial, changedElsewhere, 'main', 'd')).toBeNull();
});
