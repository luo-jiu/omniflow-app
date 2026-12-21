import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useLocalFileCommands } from './use-local-file-commands';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { warning: vi.fn(), error: vi.fn() } }));

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

function setup(platform = 'darwin') {
  const pickLocalFiles = vi.fn<() => Promise<string[]>>().mockResolvedValue(['/tmp/test.txt']);
  const setLocalFileWindows = vi.fn();
  const onOpen = vi.fn();
  let menu!: (id: string) => Promise<void>;
  const host = Object.assign(new EventTarget(), {
    electronWindow: { platform },
    document: { querySelectorAll: () => [] },
    electronAPI: {
      setLocalFileWindows, pickLocalFiles,
      onOpenLocalFiles: (handler: typeof menu) => { menu = handler; return vi.fn(); },
    },
  });
  vi.stubGlobal('window', host);
  function Harness({ blocked }: { blocked: boolean }) {
    useLocalFileCommands({ workspace: { primaryContentRef: { current: null } }, receiving: true, blocked, onOpen });
    return null;
  }
  act(() => { view = create(<Harness blocked={false} />); });
  function press(metaKey: boolean, ctrlKey: boolean, shiftKey = false) {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'o', metaKey, ctrlKey, shiftKey });
    host.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { pickLocalFiles, onOpen, setLocalFileWindows, press, choose: () => menu('main'),
    block: () => act(() => view.update(<Harness blocked />)) };
}

it.each(['darwin', 'win32', 'linux'])('routes the primary shortcut and native menu once on %s', async platform => {
  const { press, choose, pickLocalFiles, onOpen } = setup(platform);
  const mac = platform === 'darwin';
  expect(press(!mac, mac)).toBe(false);
  expect(press(mac, !mac, true)).toBe(false);
  expect(press(mac, !mac)).toBe(true);
  await choose();
  expect(pickLocalFiles).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledWith([expect.objectContaining({ name: 'test.txt' })], 'main', { kind: 'body' });
});

it('ignores cancelled or late selections and disables the menu while blocked', async () => {
  const { choose, block, setLocalFileWindows, pickLocalFiles, onOpen, press } = setup();
  expect(setLocalFileWindows).toHaveBeenLastCalledWith(['main']);
  pickLocalFiles.mockResolvedValueOnce([]);
  await choose();
  const pending = choose();
  block();
  expect(setLocalFileWindows).toHaveBeenLastCalledWith([]);
  expect(press(true, false)).toBe(false);
  await pending;
  await choose();
  expect(onOpen).not.toHaveBeenCalled();
  expect(pickLocalFiles).toHaveBeenCalledTimes(2);
});
