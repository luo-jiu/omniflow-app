import { describe, expect, it, vi } from 'vitest';
import type { FileViewerContextType } from '@/contexts/file-viewer.context';
import { beginWorkspaceSplit, createWorkspaceTabLayout, moveWorkspaceTab, openWorkspaceContent, swapWorkspaceSplit } from './layout';
import { describeLocalFiles, openLocalTabs, placeLocalFiles } from './open-local-files';

const { files } = describeLocalFiles(['/tmp/A.pdf', '/tmp/B.txt']);
const [a, b] = files.map(file => file.id);
const initial = createWorkspaceTabLayout(['one', 'two'], 'one');
const pending = beginWorkspaceSplit(initial, 'main', 'one');
const pair = openWorkspaceContent(pending, 'main', 'three');

describe('opening local files', () => {
  it('accepts Excel workbooks while skipping legacy or macro-enabled formats', () => {
    const { files, skipped } = describeLocalFiles(['/tmp/Report.XLSX', '/tmp/Report.xls', '/tmp/Report.xlsm']);
    expect(files).toEqual([expect.objectContaining({ name: 'Report.XLSX', type: 'spreadsheet' })]);
    expect(skipped).toBe(2);
  });

  it('keeps order, distinguishes paths with the same basename and reports unsupported selections', () => {
    const { files, skipped } = describeLocalFiles(['/tmp/100% #1.md', '/tmp/100% #1.md', 'D:\\work\\100% #1.md', '/tmp/test.bin']);
    expect(files.map(file => [file.name, file.type])).toEqual([['100% #1.md', 'text'], ['100% #1.md', 'text']]);
    expect(files[0].id).not.toBe(files[1].id);
    expect(skipped).toBe(1);
  });

  it('inserts at a rail position without changing the active split', () => {
    const result = placeLocalFiles(pair, 'main', files, { kind: 'rail', beforeId: 'two' })!;
    expect(result.layout.windows.main.tabs.map(t => t.id)).toEqual(['one', a, b, 'two']);
    expect(result.layout.windows.main.tabs[0]).toBe(pair.windows.main.tabs[0]);
    expect(result.layout.windows.main.activeId).toBe(a);
  });

  it('fills a pending pane and keeps the rest of a batch beside it', () => {
    const result = placeLocalFiles(pending, 'main', files, { kind: 'body', side: 'right' })!;
    expect(result.layout.windows.main.tabs[0]).toMatchObject({ left: 'one', right: a, focus: 'right' });
    expect(result.layout.windows.main.tabs.map(t => t.id)).toEqual(['one', b, 'two']);
  });

  it.each(['left', 'right'] as const)('preserves the displaced %s document after swapping panes', side => {
    const swapped = swapWorkspaceSplit(pair, 'main', 'one');
    const result = placeLocalFiles(swapped, 'main', files, { kind: 'body', side })!;
    const { tabs, activeId } = result.layout.windows.main;
    expect(tabs[0]).toMatchObject({ [side]: a, focus: side, id: activeId });
    expect(tabs[2]).toMatchObject({ left: swapped.windows.main.tabs[0][side], split: false });
    expect(new Set(tabs.map(tab => tab.id)).size).toBe(tabs.length);
    expect(tabs.flatMap(tab => tab.right ? [tab.left, tab.right] : [tab.left]).sort()).toEqual(['one', 'two', 'three', a, b].sort());
  });

  it('focuses an existing file in its own window instead of tearing it out of a pair', () => {
    const layout = moveWorkspaceTab(openWorkspaceContent(pending, 'main', a), 'one', 'aux', null);
    const result = placeLocalFiles(layout, 'main', [files[0]], { kind: 'body' })!;
    expect(result.windowId).toBe('aux');
    expect(result.layout.windows.aux.tabs[0]).toMatchObject({ left: 'one', right: a, focus: 'right' });
    expect(placeLocalFiles(layout, 'closed', files, { kind: 'body' })).toBeUndefined();
  });

  it('opens new documents without library writes or reloading an existing file', () => {
    const owner = { tabs: [{ id: a }], setFileUrl: vi.fn(), activateTab: vi.fn(), commitTabOrder: vi.fn() };
    openLocalTabs(owner as unknown as FileViewerContextType, files, 'Local',
      createWorkspaceTabLayout([a]), 'main', { kind: 'rail', beforeId: a });
    expect(owner.setFileUrl).toHaveBeenCalledTimes(1);
    expect(owner.setFileUrl).toHaveBeenCalledWith(files[1].url, 'B.txt', 'text', null, { recordRecent: false, tabTypeLabel: 'Local' });
    expect(owner.commitTabOrder).toHaveBeenCalledWith([b, a]);
    expect(owner.activateTab).toHaveBeenCalledWith(b);
  });
});
