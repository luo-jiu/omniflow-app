import type { ComponentProps } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { Modal } from '@douyinfe/semi-ui';
import { afterEach, expect, it, vi } from 'vitest';
import { CompactSelect } from '@/components/ui/compact-select';
import UploadConfirmModal from './UploadConfirmModal';

vi.mock('@douyinfe/semi-ui', () => ({
  Modal: ({ children }: ComponentProps<'section'>) => <section>{children}</section>,
  Select: Object.assign(
    ({ children, renderSelectedItem }: ComponentProps<'div'> & { renderSelectedItem?: () => React.ReactNode }) => (
      <div>{renderSelectedItem?.()}{children}</div>
    ),
    { Option: ({ children }: ComponentProps<'div'>) => <div>{children}</div> },
  ),
}));

vi.mock('@douyinfe/semi-icons', () => ({ IconCrossStroked: () => null }));

const defaultProvider = 'win-minio';
const providers = [
  { alias: defaultProvider, type: 'minio', endpoint: 'win-minio', bucket: 'files', useSSL: false, label: '', healthStatus: 'error' },
  { alias: 'mac-minio', type: 'minio', endpoint: '127.0.0.1', bucket: 'files', useSSL: false, label: '', healthStatus: 'ok' },
] satisfies ComponentProps<typeof UploadConfirmModal>['providers'];
const fileSummaries = ['风景.png', '录制.mp4', '说明.txt', '录音.mp3', '文件.zip'].map(name => ({
  name,
  size: 1024,
  relativePath: name,
}));
const baseProps = {
  visible: true,
  defaultProvider,
  providers,
  fileSummaries,
  targetNode: { id: 4, key: '4', label: '素材', libraryId: 3, path: '/测试/素材' },
  onConfirm: vi.fn(),
  onProviderChange: vi.fn(),
  onCancel: vi.fn(),
};

let renderer: ReactTestRenderer | undefined;
async function renderModal(overrides: Partial<ComponentProps<typeof UploadConfirmModal>> = {}) {
  await act(async () => {
    const element = <UploadConfirmModal {...baseProps} {...overrides} />;
    if (renderer) renderer.update(element);
    else renderer = create(element);
  });
  return renderer!.root;
}

afterEach(() => {
  act(() => renderer?.unmount());
  renderer = undefined;
  vi.clearAllMocks();
});

it('shows a single file directly and opens a bounded full list for batches', async () => {
  const root = await renderModal({ fileSummaries: fileSummaries.slice(0, 1) });
  expect(root.findByType(Modal).props.title).toBe('上传文件');
  expect(root.findAllByType('li').length).toBe(1);
  expect(root.findAllByType('button').length).toBe(0);

  await renderModal();
  expect(root.findAllByType('li').length).toBe(3);
  expect(root.findByProps({ className: 'upload-summary-name' }).children).toEqual(['共 5 个文件']);
  expect(root.findByType('button').children).toEqual(['查看全部']);
  await act(async () => root.findByType('button').props.onClick());
  expect(root.findAllByType('li').length).toBe(5);
  expect(root.findByType('ul').props.className).toContain('upload-files-expanded');
  expect(root.findByType('button').children).toEqual(['收起清单']);
});

it('keeps the folder name, file counts and child relative paths', async () => {
  const root = await renderModal({
    fileSummaries: fileSummaries.map(file => ({
      ...file,
      relativePath: `街景素材/照片/${file.name}`,
    })),
  });
  expect(root.findByType(Modal).props.title).toBe('上传文件夹');
  expect(root.findByProps({ className: 'upload-summary-name' }).children).toEqual(['街景素材']);
  expect(root.findByProps({ title: '照片 / 风景.png' }).children).toEqual(['照片 / 风景.png']);
  expect(root.findAllByType('li').length).toBe(3);
});

it('uses the plain Lucide file icon for files without a dedicated upload icon', async () => {
  const unknown = { name: '数据.xlsx', size: 64, relativePath: '数据.xlsx' };
  const root = await renderModal({ fileSummaries: [...fileSummaries, unknown] });
  await act(async () => root.findByType('button').props.onClick());

  const icons = root.findAllByProps({ className: 'upload-file-icon' });
  expect(icons.map(icon => icon.props['data-kind'])).toEqual(['image', 'video', 'text', 'audio', 'archive', 'other']);
  expect(icons.map(icon => icon.findByType('svg').props.className.split(' '))).toEqual([
    expect.arrayContaining(['lucide-file-image']),
    expect.arrayContaining(['lucide-file-video']),
    expect.arrayContaining(['lucide-file-text']),
    expect.arrayContaining(['lucide-file-audio']),
    expect.arrayContaining(['lucide-file-archive']),
    expect.arrayContaining(['lucide-file']),
  ]);
  expect(icons.at(-1)?.findAllByType('img')).toHaveLength(0);
  expect(root.findByProps({ title: unknown.name }).children).toEqual([unknown.name]);
});

it('keeps the selection and expanded files while displaying a provider failure', async () => {
  const root = await renderModal({ loading: true });
  const modal = () => root.findByType(Modal);
  const select = () => root.findByType(CompactSelect);
  expect(modal().props.okText).toBe('检查存储桶…');
  expect(select().props.disabled).toBe(true);
  modal().props.onOk();
  expect(baseProps.onConfirm).not.toHaveBeenCalled();

  await act(async () => root.findByType('button').props.onClick());
  await renderModal({ error: { storageProvider: defaultProvider, message: '请更换存储桶' } });
  expect(root.findByProps({ role: 'alert' }).children).toEqual(['请更换存储桶']);
  expect(root.findAllByType('li').length).toBe(5);
  expect(select().props.value).toBe(defaultProvider);

  await act(async () => select().props.onChange('mac-minio'));
  expect(root.findAllByProps({ role: 'alert' })).toHaveLength(0);
  expect(select().props.value).toBe('mac-minio');
  modal().props.onOk();
  expect(baseProps.onConfirm).toHaveBeenCalledTimes(1);
  expect(baseProps.onConfirm).toHaveBeenCalledWith('mac-minio');
});
