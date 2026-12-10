import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import {
  getRetainedToolWorkspaces, releaseRetainedToolWorkspaces, ToolSession, ToolSessionContext,
  useToolActivity, type ToolWorkspaceBinding,
} from './retained-workspace-store';

const binding = { host: {} } as ToolWorkspaceBinding;
let view: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => view?.unmount());
  releaseRetainedToolWorkspaces();
});

it('retains work when detached and releases only the requested library', () => {
  const a = new ToolSession('A-window', 20);
  const b = new ToolSession('B-window', 21);
  function Tasks() {
    useToolActivity(true);
    return null;
  }
  a.bind(binding);
  b.bind(binding);
  act(() => {
    view = create(<>
      <ToolSessionContext.Provider value={a}><Tasks /></ToolSessionContext.Provider>
      <ToolSessionContext.Provider value={b}><Tasks /></ToolSessionContext.Provider>
    </>);
  });
  act(() => { a.unbind(binding.host); b.unbind(binding.host); });
  expect(getRetainedToolWorkspaces()).toEqual([a, b]);
  act(() => releaseRetainedToolWorkspaces(20));
  a.send({ kind: 'resources', resources: [] });
  expect(getRetainedToolWorkspaces()).toEqual([b]);
});

it('releases an empty tool when its page goes away', () => {
  const session = new ToolSession('empty', 24);
  session.bind(binding);
  expect(getRetainedToolWorkspaces()).toEqual([session]);
  session.unbind(binding.host);
  expect(getRetainedToolWorkspaces()).toEqual([]);
});

it('refreshes its own open tree or replays a background import when that warehouse returns', async () => {
  const a = new ToolSession('A', 20);
  const b = new ToolSession('B', 21);
  const refreshA = vi.fn(), refreshB = vi.fn();
  const leaveA = a.connectDirectory(refreshA);
  a.refreshOutputDirectory(40);
  expect(refreshA.mock.calls).toEqual([[40]]);
  leaveA();
  b.connectDirectory(refreshB);
  a.refreshOutputDirectory(41);
  a.refreshOutputDirectory(41);
  expect(refreshB).not.toHaveBeenCalled();
  a.connectDirectory(refreshA);
  await Promise.resolve();
  expect(refreshA.mock.calls).toEqual([[40], [41]]);
});
