import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { WorkspaceBackdrop, type WorkspaceBackdropTarget } from './WorkspaceBackdrop';

let view: ReactTestRenderer;
afterEach(() => act(() => view.unmount()));

function setup() {
  const hosts = new Map<string, WorkspaceBackdropTarget>();
  const register = (id: string, target: WorkspaceBackdropTarget | null) => {
    if (target) hosts.set(id, target);
    else hosts.delete(id);
  };
  const getAnimations = vi.fn<() => { finished: Promise<void> }[]>().mockReturnValue([]);
  const windows = (child: boolean) => <>
    <WorkspaceBackdrop windowId="main" register={register} />
    {child && <WorkspaceBackdrop windowId="child" register={register} />}
  </>;
  act(() => {
    view = create(windows(true), { createNodeMock: () => ({ getAnimations }) });
  });
  const show = (id: string, color: string | null) => act(() => {
    hosts.get(id)!.setBackground(color ? <div data-color={color} /> : null);
  });
  const colors = () => view.root.findAllByProps({ className: 'workspace-light' })
    .map(node => [node.props['data-visible'], node.props.children?.props['data-color']]);
  return { hosts, show, colors, getAnimations, closeChild: () => act(() => view.update(windows(false))) };
}

it('keeps the outgoing light until fade-out ends and ignores stale finishes after a rapid return', async () => {
  const { show, colors, getAnimations } = setup();
  let finish!: () => void;
  const finished = new Promise<void>(resolve => { finish = resolve; });
  getAnimations.mockReturnValueOnce([{ finished }]);
  show('main', 'blue');
  show('child', 'gold');
  show('child', null);
  expect(colors()).toEqual([[true, 'blue'], [undefined, 'gold']]);
  show('child', 'rose');
  await act(async () => finish());
  expect(colors()).toEqual([[true, 'blue'], [true, 'rose']]);
  getAnimations.mockReturnValueOnce([{ finished: Promise.resolve() }]);
  await act(async () => { show('main', null); });
  expect(colors()).toEqual([[undefined, undefined], [true, 'rose']]);
});

it('clears immediately without motion and unregisters only the closed window', () => {
  const { hosts, show, colors, closeChild } = setup();
  const main = hosts.get('main');
  expect(hosts.get('child')?.element).not.toBe(main?.element);
  show('child', 'gold');
  show('child', null);
  expect(colors()[1]).toEqual([undefined, undefined]);
  closeChild();
  expect(hosts.has('child')).toBe(false);
  expect(hosts.get('main')).toBe(main);
});
