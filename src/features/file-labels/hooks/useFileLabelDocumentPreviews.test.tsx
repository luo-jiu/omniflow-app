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
