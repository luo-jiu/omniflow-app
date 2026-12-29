import { act, create } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import type { FileLabelManagementResult } from '../components/FileLabelManagementDialog';
import { useFileLabelManagementDialogs } from './useFileLabelManagementDialogs';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('@/components/ui/compact-modal', () => ({ CompactModal: () => null }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'test-token', getUsername: () => 'test-user' } }));

const label: TagItem = {
  id: 23, libraryId: 42, name: '读完', color: '#5588FF', enabled: 1, sortOrder: 1, usage: 'file_label',
};

afterEach(() => vi.unstubAllGlobals());

it('cancels a delete on scope change and ignores a late confirmation', async () => {
  let settle!: (result: FileLabelManagementResult) => void;
  const open = vi.fn<(type: string, props: unknown, requestId: string) => Promise<FileLabelManagementResult>>()
    .mockImplementation(() => new Promise(resolve => { settle = resolve; }));
  const cancel = vi.fn().mockResolvedValue(false);
  vi.stubGlobal('window', { electronOverlay: { open, cancel } });
  const onDelete = vi.fn();
  const onRename = vi.fn();
  let dialogs!: ReturnType<typeof useFileLabelManagementDialogs>;
  function Probe({ scopeKey }: { scopeKey: string }) {
    dialogs = useFileLabelManagementDialogs({ scopeKey, onDelete, onRename });
    return null;
  }

  let view!: ReturnType<typeof create>;
  act(() => { view = create(<Probe scopeKey="old-library" />); });
  try {
    const deletion = dialogs.confirmDeleteLabel(label);
    expect(open).toHaveBeenCalledWith('file-label-management', { mode: 'delete', name: label.name }, expect.any(String));
    act(() => { view.update(<Probe scopeKey="new-library" />); });
    expect(cancel).toHaveBeenCalledWith(open.mock.calls[0][2]);
    settle({ type: 'delete' });
    await deletion;
    expect(onDelete).not.toHaveBeenCalled();
  } finally {
    act(() => view.unmount());
  }
});

it('reopens the rename dialog with the submitted draft and error for a retry', async () => {
  const open = vi.fn()
    .mockResolvedValueOnce({ type: 'rename', name: ' 稍后再读 ', color: '#449944' })
    .mockResolvedValueOnce({ type: 'rename', name: label.name, color: '#449944' });
  vi.stubGlobal('window', { electronOverlay: { open } });
  const onRename = vi.fn().mockRejectedValueOnce(new Error('已有同名标签')).mockResolvedValueOnce(undefined);
  const onDelete = vi.fn();
  let dialogs!: ReturnType<typeof useFileLabelManagementDialogs>;
  function Probe() {
    dialogs = useFileLabelManagementDialogs({ scopeKey: 'library', onDelete, onRename });
    return null;
  }

  let view!: ReturnType<typeof create>;
  act(() => { view = create(<Probe />); });
  try {
    await dialogs.renameLabel(label);
    expect(open).toHaveBeenNthCalledWith(2, 'file-label-management', {
      mode: 'rename', name: label.name, color: label.color, draft: '稍后再读', draftColor: '#449944', error: { key: 'tags.management.renameFailed' },
    }, expect.any(String));
    expect(onRename).toHaveBeenNthCalledWith(1, label, '稍后再读', '#449944');
    expect(onRename).toHaveBeenNthCalledWith(2, label, label.name, '#449944');
  } finally {
    act(() => view.unmount());
  }
});
