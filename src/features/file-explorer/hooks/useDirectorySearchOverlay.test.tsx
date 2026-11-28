import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDirectorySearchOverlay } from './useDirectorySearchOverlay';

const mocks = vi.hoisted(() => ({
  scope: 'account-a',
  open: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { error: mocks.toastError } }));
vi.mock('@/service/overlay/overlay.api', () => ({ openOverlaySession: mocks.open }));
vi.mock('@/features/file-viewer/session/useViewerAccountScope', () => ({
  useViewerAccountScope: () => mocks.scope,
}));
vi.mock('../components/directory-tree/modals/DirectorySearchDialog', () => ({ default: () => null }));

let renderer: ReactTestRenderer | undefined;
let openSearch: () => void;

function Probe({ libraryId = 3, visible = true }) {
  const search = useDirectorySearchOverlay(libraryId, visible);
  openSearch = search.openSearch;
  return search.searchFallback;
}

function pendingSession() {
  let reject!: (error: Error) => void;
  const result = new Promise<never>((_resolve, rejectResult) => { reject = rejectResult; });
  const cancel = vi.fn().mockResolvedValue(true);
  return { result, cancel, reject };
}

beforeEach(() => {
  mocks.scope = 'account-a';
  mocks.open.mockReset();
  mocks.toastError.mockReset();
  vi.stubGlobal('window', { electronOverlay: {} });
});

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.unstubAllGlobals();
});

describe('目录树搜索浮层', () => {
  it('只打开一个输入框，收起侧栏时取消，隐藏期间不打开', () => {
    const session = pendingSession();
    mocks.open.mockReturnValue(session);
    act(() => { renderer = create(<Probe />); });

    act(() => {
      openSearch();
      openSearch();
    });
    expect(mocks.open.mock.calls).toEqual([['directory-search', null]]);

    act(() => renderer!.update(<Probe visible={false} />));
    expect(session.cancel).toHaveBeenCalledTimes(1);
    act(() => openSearch());
    expect(mocks.open).toHaveBeenCalledTimes(1);
  });

  it('切账号、切库和卸载各自取消对应会话，旧请求失败不影响新搜索', async () => {
    const first = pendingSession();
    const second = pendingSession();
    const third = pendingSession();
    mocks.open.mockReturnValueOnce(first).mockReturnValueOnce(second).mockReturnValueOnce(third);
    act(() => { renderer = create(<Probe />); });
    act(() => openSearch());

    mocks.scope = 'account-b';
    act(() => renderer!.update(<Probe />));
    expect(first.cancel).toHaveBeenCalledTimes(1);
    act(() => openSearch());
    await act(async () => first.reject(new Error('过期请求')));
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(second.cancel).not.toHaveBeenCalled();

    act(() => renderer!.update(<Probe libraryId={4} />));
    expect(second.cancel).toHaveBeenCalledTimes(1);
    act(() => openSearch());
    act(() => renderer!.unmount());
    renderer = undefined;
    expect(third.cancel).toHaveBeenCalledTimes(1);
  });
});
