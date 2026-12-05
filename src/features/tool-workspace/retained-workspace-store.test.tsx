import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import {
  getRetainedToolWorkspaces, releaseRetainedToolWorkspaces, ToolSession, ToolSessionContext,
  useToolActivity, useToolCompletedTasks, type ToolWorkspaceBinding,
} from './retained-workspace-store';

const binding = { host: {} } as ToolWorkspaceBinding;
let view: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => view?.unmount());
  releaseRetainedToolWorkspaces();
});

it('retains queued, failed and running work while detached and clears only successful results in the selected owner', () => {
  const a = new ToolSession('A-window', 20, 'account-A');
  const b = new ToolSession('B-window', 21, 'account-B');
  const doneA = vi.fn(), doneB = vi.fn();
  let toolbar!: ReturnType<typeof useToolCompletedTasks>;
  function Tasks({ done, count }: { done: () => void; count: number }) {
    useToolActivity(true); // Work waiting for input or retry.
    useToolActivity(true, count ? done : undefined, count);
    return null;
  }
  function Toolbar({ owner }: { owner: string }) {
    toolbar = useToolCompletedTasks(owner);
    return null;
  }
  const render = (owner: string, completed: number) => <>
    <ToolSessionContext.Provider value={a}><Tasks done={doneA} count={completed} /></ToolSessionContext.Provider>
    <ToolSessionContext.Provider value={b}><Tasks done={doneB} count={1} /></ToolSessionContext.Provider>
    <Toolbar owner={owner} />
  </>;
  a.bind(binding);
  act(() => { view = create(render('account-A', 0)); });
  expect(toolbar.doneTaskCount).toBe(0);
  act(() => { a.unbind(binding.host); b.bind(binding); view!.update(render('account-B', 2)); });
  expect(getRetainedToolWorkspaces()).toContain(a);
  expect(toolbar.doneTaskCount).toBe(1);
  toolbar.clearCompleted();
  expect(doneB).toHaveBeenCalledOnce();
  expect(doneA).not.toHaveBeenCalled();
  act(() => { b.unbind(binding.host); a.bind(binding); view!.update(render('account-A', 2)); });
  expect(toolbar.doneTaskCount).toBe(2);
  toolbar.clearCompleted();
  expect(doneA).toHaveBeenCalledOnce();
  act(() => releaseRetainedToolWorkspaces(20));
  a.send({ kind: 'resources', resources: [] });
  expect(getRetainedToolWorkspaces()).toEqual([b]);
});

it('releases an empty tool when its page goes away', () => {
  const session = new ToolSession('empty', 24, 'A');
  session.bind(binding);
  expect(getRetainedToolWorkspaces()).toEqual([session]);
  session.unbind(binding.host);
  expect(getRetainedToolWorkspaces()).toEqual([]);
});

it('refreshes its own open tree or replays a background import when that warehouse returns', async () => {
  const a = new ToolSession('A', 20, 'owner-A');
  const b = new ToolSession('B', 21, 'owner-B');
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
