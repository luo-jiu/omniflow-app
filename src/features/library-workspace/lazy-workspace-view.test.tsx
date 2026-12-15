import { act, create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { lazyWorkspaceView } from './lazy-workspace-view';
import { flushWindowTextDrafts } from '@/features/file-viewer/services/text-edit-lease';

vi.mock('@/features/file-viewer/services/text-edit-lease', () => ({ flushWindowTextDrafts: vi.fn() }));

it('keeps the workspace on import failure and reloads only after an explicit click and successful draft flush', async () => {
  const load = vi.fn<() => Promise<{ default: (props: { title: string }) => JSX.Element }>>()
    .mockRejectedValue(new TypeError('Failed to fetch dynamically imported module'));
  const View = lazyWorkspaceView(load, { 'data-scroll-under-tabs': 'viewer' });
  const workspace = (title: string) => <main><nav>Fixture directory</nav><View title={title} /></main>;
  const renderer = create(workspace('First selection'));
  const reload = vi.fn();
  vi.stubGlobal('window', { location: { reload } });
  const detachedReload = vi.fn();
  const click = { currentTarget: { isConnected: true, ownerDocument: { defaultView: { location: { reload: detachedReload } } } } };
  try {
    await act(async () => {});
    const directory = renderer.root.findByType('nav');
    expect(renderer.root.findAllByProps({ 'data-scroll-under-tabs': 'viewer' })).toHaveLength(0);
    expect(renderer.root.findByProps({ role: 'alert' }).children.join('')).toContain('请先保存');
    expect(flushWindowTextDrafts).not.toHaveBeenCalled();
    act(() => renderer.update(workspace('Current selection')));
    expect(load).toHaveBeenCalledTimes(1);
    vi.mocked(flushWindowTextDrafts).mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await act(async () => renderer.root.findByType('button').props.onClick(click));
    expect(reload).not.toHaveBeenCalled();
    expect(JSON.stringify(renderer.toJSON())).toContain('草稿无法持久化');
    expect(renderer.root.findByType('nav')).toBe(directory);
    await act(async () => renderer.root.findByType('button').props.onClick(click));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(detachedReload).not.toHaveBeenCalled();
  } finally { act(() => renderer.unmount()); vi.unstubAllGlobals(); }
});
