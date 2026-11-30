import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { FileLabelDocumentPreview } from '../services/file-label-document-preview';
import type { FileLabelResult } from '../services/file-label-results.api';
import { useFileLabelDocumentPreviews } from './useFileLabelDocumentPreviews';

const load = vi.hoisted(() => vi.fn());
vi.mock('../services/file-label-document-preview', () => ({
  isFileLabelDocumentPreviewSupported: () => true,
  loadFileLabelDocumentPreview: load,
}));

it('limits concurrent previews and discards the previous scope’s completion for a reused node id', async () => {
  const pending: Array<{
    nodeId: number;
    current: () => boolean;
    signal: AbortSignal;
    finish: (preview: FileLabelDocumentPreview) => void;
  }> = [];
  load.mockImplementation((node: FileLabelResult, _libraryId: number, current: () => boolean, signal: AbortSignal) => (
    new Promise<FileLabelDocumentPreview>(finish => pending.push({ nodeId: node.id, current, signal, finish }))
  ));
  const nodes: FileLabelResult[] = [8, 9, 10, 11].map(id => ({ id, libraryId: 42, parentId: 4, type: 'file', name: `${id}.txt` }));
  const oldPreview = { kind: 'text', lines: ['旧内容'] } satisfies FileLabelDocumentPreview;
  const newPreview = { kind: 'text', lines: ['当前内容'] } satisfies FileLabelDocumentPreview;
  let result!: ReturnType<typeof useFileLabelDocumentPreviews>;
  function View(props: { scopeKey: string; nodes: readonly FileLabelResult[] }) {
    result = useFileLabelDocumentPreviews({ ...props, libraryId: 42, active: true });
    return null;
  }
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    act(() => { viewer = TestRenderer.create(<View scopeKey="a" nodes={nodes} />); });
    expect(pending.map(job => job.nodeId)).toEqual([8, 9, 10]);
    act(() => viewer.update(<View scopeKey="b" nodes={nodes.slice(0, 1)} />));
    expect(pending.map(job => job.nodeId)).toEqual([8, 9, 10]);
    expect(pending.every(job => !job.current() && job.signal.aborted)).toBe(true);
    await act(async () => { pending[0].finish(oldPreview); });
    expect(result.get(8)).toBeUndefined();
    expect(pending.map(job => job.nodeId)).toEqual([8, 9, 10, 8]);
    await act(async () => { pending[1].finish(oldPreview); pending[2].finish(oldPreview); pending[3].finish(newPreview); });
    expect([...result]).toEqual([[8, newPreview]]);
  } finally {
    act(() => viewer?.unmount());
  }
});

it('keeps a ready page during brief tab switches, cancels hidden reads and releases the idle cache', async () => {
  const nodes: FileLabelResult[] = [8, 9].map(id => ({ id, libraryId: 42, parentId: 4, type: 'file', name: `${id}.pdf` }));
  const page: FileLabelDocumentPreview = { kind: 'pdf', url: 'data:image/png;base64,AA==' };
  const reads: number[] = [];
  let pending!: { signal: AbortSignal; finish: (preview: FileLabelDocumentPreview) => void };
  load.mockImplementation((node: FileLabelResult, _id: number, _current: () => boolean, signal: AbortSignal) => {
    reads.push(node.id);
    if (node.id === 8) return Promise.resolve(page);
    return new Promise<FileLabelDocumentPreview>(finish => { pending = { signal, finish }; });
  });
  let result!: ReturnType<typeof useFileLabelDocumentPreviews>;
  function View({ active, retainPreviews = false, scopeKey = 'a' }: { active: boolean; retainPreviews?: boolean; scopeKey?: string }) {
    result = useFileLabelDocumentPreviews({ nodes, active, retainPreviews, scopeKey, libraryId: 42 });
    return null;
  }
  let viewer!: TestRenderer.ReactTestRenderer;
  try {
    await act(async () => { viewer = TestRenderer.create(<View active />); });
    const ready = result;
    expect(ready.get(8)).toBe(page);
    await act(async () => { viewer.update(<View active={false} retainPreviews />); });
    expect(result).toBe(ready);
    expect(pending.signal.aborted).toBe(true);
    await act(async () => { pending.finish(page); });
    expect(result.has(9)).toBe(false);
    expect(reads).toEqual([8, 9]);

    await act(async () => { viewer.update(<View active />); });
    expect(result).toBe(ready);
    expect(reads).toEqual([8, 9, 9]);
    await act(async () => { viewer.update(<View active={false} />); pending.finish(page); });
    expect(result.size).toBe(0);
    await act(async () => { viewer.update(<View active />); });
    expect(reads).toEqual([8, 9, 9, 8, 9]);
    await act(async () => { viewer.update(<View active={false} retainPreviews scopeKey="b" />); pending.finish(page); });
    expect(result.size).toBe(0);
    expect(reads).toEqual([8, 9, 9, 8, 9]);
  } finally {
    act(() => viewer?.unmount());
  }
});
