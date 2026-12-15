import { beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeAgentToolResult } from '../agent-tool-broker';
import { createAgentToolRegistry } from '../agent-tool-registry';
import { projectAgentToolResultForProvider } from '../agent-tool-result-projection';
import { runAgentDocument } from '../documents/document-runner';
import { libraryDocumentTools } from './library-document-tools';

vi.mock('../documents/document-runner', () => ({ runAgentDocument: vi.fn() }));
const registry = createAgentToolRegistry(libraryDocumentTools).createSnapshot();

function context() {
  return {
    signal: new AbortController().signal,
    appContext: { libraryId: 3, platform: 'darwin' as const, selectedNodeIds: [] },
    onProgress: vi.fn(),
    readLibraryMetadata: vi.fn(async () => ({
      libraryId: 3, node: { id: 7, libraryId: 3, parentId: 1, name: 'a', type: 'file' as const, ext: 'pdf' },
    })),
    readLibraryDocument: vi.fn(async () => Buffer.from('abc')),
    readLibraryDocumentImage: vi.fn(async () => ({ imageId: 'img-1' })),
    readOutputTokenBudget: 1000,
  };
}

async function providerResult(name: string, input: unknown, ctx = context()) {
  const result = await registry.execute(name, input, ctx);
  return JSON.parse(projectAgentToolResultForProvider(normalizeAgentToolResult(result), 1024).content);
}

describe('library document tools', () => {
  beforeEach(() => { vi.mocked(runAgentDocument).mockReset(); });

  it('delivers the inspection through the broker without mutating the original path', async () => {
    const ctx = context();
    vi.mocked(runAgentDocument).mockResolvedValue({ pageCount: 2 });
    await expect(providerResult('library.document.inspect', Object.freeze({ path: '/a.pdf' }), ctx))
      .resolves.toEqual({ ok: true, data: { nodeId: 7, format: 'pdf', pageCount: 2 } });
    expect(ctx.readLibraryDocument).toHaveBeenCalledWith(7, ctx.signal);
  });

  it('rejects ambiguous targets before reading metadata', async () => {
    const ctx = context();
    await expect(registry.execute('library.document.inspect', { path: '/a.pdf', nodeId: 8 }, ctx)).rejects.toThrow();
    expect(ctx.readLibraryMetadata).not.toHaveBeenCalled();
    expect(ctx.readLibraryDocument).not.toHaveBeenCalled();
  });

  it('delivers spreadsheet statistics alongside incomplete source evidence', async () => {
    const statistics = { operation: 'sum', value: 12, complete: false, numericCount: 3, excludedValues: 0, missingCachedValues: 1 };
    vi.mocked(runAgentDocument).mockResolvedValue({ sheet: 'Totals', statistics, warnings: ['missing formula cache'] });
    await expect(providerResult('library.document.query', {
      nodeId: 7, format: 'xlsx', range: 'B2:B5', aggregate: { column: 'B', operation: 'sum' },
    })).resolves.toMatchObject({ ok: true, data: { statistics, warnings: ['missing formula cache'], sheet: 'Totals' } });
  });

  it.each([
    { aggregate: { column: 'B', operation: 'median' } },
    { filters: [{ column: 'B', operator: 'neq', value: 0 }] },
  ])('rejects unsupported spreadsheet operators before downloading the workbook: %j', async invalid => {
    const ctx = context();
    await expect(registry.execute('library.document.query', { nodeId: 7, format: 'xlsx', ...invalid }, ctx))
      .rejects.toThrow();
    expect(ctx.readLibraryDocument).not.toHaveBeenCalled();
  });

  it('passes the resource origin to the document worker and preserves its warnings', async () => {
    vi.mocked(runAgentDocument).mockResolvedValue({ text: '', page: 1, warnings: ['扫描页'] });
    await expect(providerResult('library.document.read', { nodeId: 7, format: 'pdf' }))
      .resolves.toMatchObject({ data: { warnings: ['扫描页'] } });
    expect(runAgentDocument).toHaveBeenCalledWith(expect.objectContaining({ source: 'library' }), expect.anything());
  });

  it('rejects revision changes before returning content', async () => {
    await expect(registry.execute('library.document.read', { nodeId: 7, format: 'pdf', revision: 'old' }, context()))
      .rejects.toThrow('版本已变化');
    expect(runAgentDocument).not.toHaveBeenCalled();
  });

  it('uses the returned offset, column and revision to resume a page', async () => {
    vi.mocked(runAgentDocument).mockResolvedValue({ text: 'first\nsecond', page: 2, pageCount: 3 });
    const input = { nodeId: 7, format: 'pdf', page: 2, limit: 1 };
    const { data } = await providerResult('library.document.read', input);
    expect(data).toMatchObject({ content: 'L1: first', hasMore: true, nextOffset: 2, nextColumn: 1 });
    await expect(providerResult('library.document.read', { ...input, offset: data.nextOffset,
      column: data.nextColumn, revision: data.revision })).resolves.toMatchObject({ data: { content: 'L2: second', hasMore: false } });
  });

  it.each(['pdf', 'pptx'])('uses only the authorized image reader for %s', async format => {
    const ctx = context();
    const input = { nodeId: 7, format, page: 1 };
    await expect(providerResult('library.document.view', input, ctx)).resolves.toEqual({ ok: true, data: { imageId: 'img-1' } });
    expect(ctx.readLibraryDocumentImage).toHaveBeenCalledWith(input, ctx.signal);
    expect(ctx.readLibraryDocument).not.toHaveBeenCalled();
    expect(runAgentDocument).not.toHaveBeenCalled();
  });
});
