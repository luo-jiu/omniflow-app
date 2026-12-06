import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { createThemeSnapshot, createThemeState } from '@/features/appearance/theme-state';
import { toThemeView } from '@/features/appearance/theme-view';
import { getDirectoryBuiltInIcon } from '@/features/file-explorer/utils/file-node-icon';
import { MINIMAL_FOLDER_THEME_IDS } from '@/shared/minimal-node-icons';
import { BookmarkFolderIcon, BookmarkVisual } from './bookmark-visuals';

const folder = { id: 42, ownerUserId: 51, sortOrder: 0, kind: 'folder' as const, title: 'Fixture folder' };

it('keeps a decoded bookmark favicon and retries a broken saved image when the row is shown', () => {
  const observe = vi.fn(() => () => {});
  const item = { ...folder, kind: 'url' as const, url: 'https://example.test/' };
  const broken = { dataUrl: 'data:image/png,broken', signature: 'test' };
  const view = create(<BookmarkVisual item={item} displayIcon={broken} observeIcon={observe} />, { createNodeMock: () => ({}) });
  expect(observe).not.toHaveBeenCalled();
  act(() => view.root.findByType('img').props.onError());
  expect(view.root.findByType('img').props.style.display).toBe('none');
  expect(observe).toHaveBeenCalledTimes(1);
  const repaired = { dataUrl: 'data:image/png,repaired', signature: 'test' };
  act(() => view.update(<BookmarkVisual item={item} displayIcon={repaired} observeIcon={observe} />));
  act(() => view.root.findByType('img').props.onLoad());
  expect(view.root.findByType('img').props.style.display).toBeUndefined();
  expect(view.root.findAllByType('svg')).toHaveLength(0);
  act(() => view.unmount());
});

it.each(['light', 'dark'] as const)('matches the directory tree shape and keeps overflow gold in %s mode', mode => {
  const icons = ['omniflow.material', 'omniflow.outline', ...Object.values(MINIMAL_FOLDER_THEME_IDS)];
  for (const iconThemeId of icons) {
    const snapshot = createThemeSnapshot(createThemeState({
      accountScope: 'user:51', ownerEpoch: 'test', systemMode: mode, selection: { mode, colorThemeId: 'omniflow.default', iconThemeId },
    }), () => undefined);
    const render = (expanded: boolean) => <AppearanceViewContext.Provider value={toThemeView(snapshot)}>
      <section id="tree">{getDirectoryBuiltInIcon('DEF', 0, expanded)}</section>
      <section id="bookmark"><BookmarkVisual item={folder} expanded={expanded} /></section>
      <section id="more"><BookmarkFolderIcon overflow expanded={expanded} /></section>
    </AppearanceViewContext.Provider>;
    const view = create(render(false));
    let closed = '';
    for (const expanded of [false, true]) {
      act(() => view.update(render(expanded)));
      const src = view.root.findByProps({ id: 'tree' }).findByType('img').props.src;
      if (expanded) expect(src).not.toBe(closed);
      else closed = src;
      expect(view.root.findByProps({ id: 'bookmark' }).findByType('img').props).toMatchObject({ src, alt: '' });
      const more = view.root.findByProps({ id: 'more' });
      if (iconThemeId.startsWith('omniflow.minimal')) {
        const mask = more.findByType('span');
        expect(mask.props.style.mask).toContain(src);
        expect(mask.props.style.backgroundColor).toBe(mode === 'dark' ? '#f9a825' : '#b58932');
      } else {
        expect(more.findByType('img').props).toMatchObject({ src, alt: '' });
      }
    }
    act(() => view.unmount());
  }
});
