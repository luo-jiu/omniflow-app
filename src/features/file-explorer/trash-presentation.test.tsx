import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { getTranslator, type AppLocale } from '@/shared/i18n';
import { formatDeletedAt, formatStorageLocation } from './trash-presentation';
import { useTrashConfirmation } from './hooks/useTrashConfirmation';

const mocks = vi.hoisted(() => ({ open: vi.fn(), update: vi.fn(), destroy: vi.fn() }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: mocks.open }));
vi.mock('@douyinfe/semi-ui', () => ({ Toast: {} }));

it('updates an open confirmation in place and retains its original callback', () => {
  mocks.open.mockReturnValue({ update: mocks.update, destroy: mocks.destroy });
  const confirm = vi.fn(async () => {});
  function Dialog({ locale }: { locale: AppLocale }) {
    const open = useTrashConfirmation(getTranslator(locale));
    return <button onClick={() => open({ kind: 'clear', count: 1 }, confirm)}>Fixture</button>;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Dialog locale="zh-CN" />); });
  act(() => renderer.root.findByType('button').props.onClick());
  expect(mocks.open).toHaveBeenCalledWith(expect.objectContaining({ title: '确认清空回收站？', onOk: confirm }));

  act(() => renderer.update(<Dialog locale="en-US" />));
  expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ title: 'Empty Trash?', content: expect.stringContaining('1 item') }));
  expect(mocks.open).toHaveBeenCalledOnce();
  expect(confirm).not.toHaveBeenCalled();
  act(() => renderer.unmount());
  expect(mocks.destroy).toHaveBeenCalledOnce();
});

it('formats the same timestamp and keeps source storage names as supplied', () => {
  const stamp = new Date(2026, 11, 2, 15, 45).toISOString();
  expect(formatDeletedAt('zh-CN', stamp)).toContain('2026年12月2日');
  expect(formatDeletedAt('en-US', stamp)).toContain('Dec 2, 2026');
  expect(formatStorageLocation(getTranslator('en-US'), { storageBucket: '测试桶', fileCount: 2 })).toBe('Bucket 测试桶 · 2 files');
});
