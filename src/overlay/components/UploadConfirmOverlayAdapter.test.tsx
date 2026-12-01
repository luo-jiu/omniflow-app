import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { UploadProviderCheckResult } from '@/shared/upload-confirm-overlay';
import UploadConfirmModal from '@/features/file-explorer/components/directory-tree/modals/UploadConfirmModal';
import { UploadConfirmOverlayAdapter } from './UploadConfirmOverlayAdapter';

vi.mock('@/features/file-explorer/components/directory-tree/modals/UploadConfirmModal', () => ({
  default: () => null,
}));

it('keeps the same upload form open after a failed check and lets the user pick another provider', async () => {
  let complete!: (result: UploadProviderCheckResult) => void;
  const check = vi.fn().mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  check.mockResolvedValueOnce({ available: true });
  const onResolve = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  const onCancel = vi.fn();

  act(() => {
    renderer = TestRenderer.create(
      <UploadConfirmOverlayAdapter
        props={{
          defaultProvider: 'offline',
          providers: [],
          fileSummaries: [{ name: '雨.png', size: 17, relativePath: '图/雨.png' }],
          targetNode: { id: 1, key: 'dir', label: '素材', libraryId: 9, path: '/素材' },
        }}
        onCheckUploadProvider={check}
        onResolve={onResolve}
        onCancel={onCancel}
      />,
    );
  });
  const modal = () => renderer.root.findByType(UploadConfirmModal).props;
  try {
    act(() => {
      modal().onConfirm('offline');
      modal().onConfirm('offline');
    });
    expect(check).toHaveBeenCalledOnce();
    expect(modal().loading).toBe(true);

    await act(async () => complete({ available: false, message: '离线' }));
    expect(modal().loading).toBe(false);
    expect(modal().error).toEqual({ storageProvider: 'offline', message: '离线' });
    expect(modal().fileSummaries).toHaveLength(1);
    expect(modal().targetNode.path).toBe('/素材');
    expect(onCancel).not.toHaveBeenCalled();
    expect(onResolve).not.toHaveBeenCalled();

    act(() => modal().onProviderChange('online'));
    expect(modal().error).toBeUndefined();
    await act(async () => modal().onConfirm('online'));
    expect(check.mock.calls).toEqual([['offline'], ['online']]);
    expect(onResolve).not.toHaveBeenCalled();
  } finally {
    act(() => renderer.unmount());
  }
});
