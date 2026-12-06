import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import ToolWorkspace, { type ToolWorkspaceProps } from './index';
import RetainedToolContent from './RetainedToolContent';
import { ToolSession } from './retained-workspace-store';
import { playlistWorkspaceKey, type MpdWorkspaceSource } from './types';

vi.mock('./index', () => ({ default: () => null }));

function source(tabId: string, id: string, capturedAt: number): MpdWorkspaceSource {
  const url = `https://example.test/${id}.mpd`;
  const manifest = { baseUrl: url, hasDrm: false, protections: [], representations: [] };
  return {
    resource: { id, tabId, url, capturedAt, source: 'network', kind: 'manifest' },
    manifest, plan: { ...manifest, manifestUrl: url, headers: {} },
  };
}

it('retains MPD rows across batches and scopes duplicate capture ids to their source tab', () => {
  const session = new ToolSession('owner/library/window', 3, 'owner');
  const leave = session.connectRoute();
  const first = source('one', 'same', 1), second = source('two', 'same', 2), newest = source('two', 'new', 3);
  const render = () => <RetainedToolContent session={session} binding={null} />;
  let view: ReactTestRenderer | undefined;
  try {
    session.send({ kind: 'mpd-download', sources: [first, second, first] });
    act(() => { view = create(render()); });
    const props = (): ToolWorkspaceProps => view!.root.findByType(ToolWorkspace).props as ToolWorkspaceProps;
    const queue = () => props().mpdWorkspace!;
    const rows = () => queue().mpdRequests;
    expect(props().mediaProcessingRequest?.kind).toBe('mpd-download');
    expect(rows().map(row => row.resource)).toEqual([second.resource, first.resource]);
    expect(queue().activeMpdKey).toBeNull();
    const firstRow = rows()[1];
    const key = playlistWorkspaceKey(first.resource);
    act(() => { queue().onSelectMpd(key); });
    session.send({ kind: 'mpd-download', sources: [first, newest] });
    act(() => { view!.update(render()); });
    expect(rows().map(row => row.resource)).toEqual([newest.resource, second.resource, first.resource]);
    expect(rows()[2]).toBe(firstRow);
    expect(queue().activeMpdKey).toBe(key);
    act(() => { queue().onRemoveMpd(key); });
    expect(queue().activeMpdKey).toBeNull();
    expect(rows().map(row => row.resource)).toEqual([newest.resource, second.resource]);
    session.send({ kind: 'mpd-download', sources: [first] });
    act(() => { view!.update(render()); });
    expect(rows()[0].id).toBeGreaterThan(firstRow.id);
  } finally {
    act(() => view?.unmount());
    leave();
    session.dispose();
  }
});

it('opens a tree file in the same queue, selects it once, and keeps other media and playlist work', () => {
  const session = new ToolSession('owner/library/window', 19, 'owner');
  const leave = session.connectRoute();
  const node = { id: 7, libraryId: 19, type: 'file', name: 'movie', ext: 'mp4', fileSize: 120 };
  const captured = { ...source('tab', 'clip', 2).resource, kind: 'media' as const };
  const render = () => <RetainedToolContent session={session} binding={null} />;
  let view: ReactTestRenderer | undefined;
  try {
    session.send({ kind: 'mpd-download', sources: [source('tab', 'list', 1)] });
    session.send({ kind: 'resources', resources: [captured] });
    session.send({ kind: 'library-file', node });
    act(() => { view = create(render()); });
    const props = (): ToolWorkspaceProps => view!.root.findByType(ToolWorkspace).props as ToolWorkspaceProps;
    expect(props().mediaProcessingRequest?.kind).toBe('resources');
    expect(props().mediaQueue.entries.map(row => [row.input.source, row.checked])).toEqual([['capture', false], ['library', true]]);
    expect(props().mediaQueue.entries[1].input).toMatchObject({ nodeId: 7, libraryId: 19, name: 'movie.mp4', fileSize: 120 });
    const request = props().mediaProcessingRequest;
    session.send({ kind: 'library-file', node: { ...node, libraryId: 27 } });
    act(() => { view!.update(render()); });
    expect(props().mediaProcessingRequest).toBe(request);
    session.send({ kind: 'library-file', node });
    act(() => { view!.update(render()); });
    expect(props().mediaProcessingRequest?.id).toBeGreaterThan(request!.id);
    expect(props().mediaQueue.entries).toHaveLength(2);
    expect(props().mpdWorkspace!.mpdRequests).toHaveLength(1);
  } finally {
    act(() => view?.unmount());
    leave();
    session.dispose();
  }
});
