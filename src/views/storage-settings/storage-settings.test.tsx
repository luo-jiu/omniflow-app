import type { ReactNode } from 'react';
import { CompactSelect } from '@/components/ui/compact-select';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type { ProviderItem, RoutingRule } from '@/features/storage-config/services/storage-config.api';
import StorageSettings from './index';

const api = vi.hoisted(() => ({
  fetchProviders: vi.fn(),
  fetchRoutingRules: vi.fn(),
}));
vi.mock('@/features/storage-config/services/storage-config.api', () => api);
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/components/ui/compact-confirm', () => ({ openCompactConfirm: vi.fn() }));
vi.mock('@douyinfe/semi-icons', () => Object.fromEntries(
  ['IconChevronLeft', 'IconDelete', 'IconEdit', 'IconPlus', 'IconTick'].map(key => [key, () => null]),
));
vi.mock('@douyinfe/semi-ui', async () => {
  const { forwardRef } = await import('react');
  const Text = ({ children }: { children?: ReactNode }) => <span>{children}</span>;
  return {
    Button: ({ children, onClick }: { children?: ReactNode; onClick?: () => void }) => <button onClick={onClick}>{children}</button>,
    Empty: ({ description }: { description: string }) => <span>{description}</span>,
    Input: () => null, InputNumber: () => null,
    Modal: ({ visible, children }: { visible?: boolean; children?: ReactNode }) => visible ? <div>{children}</div> : null,
    Select: forwardRef(function Select() { return null; }),
    Switch: () => null, Tag: Text, Toast: { error: vi.fn() }, Typography: { Title: Text },
    Table: ({ columns, dataSource }: {
      columns: { title: string; dataIndex?: string; render: (value: unknown, item: object) => ReactNode }[];
      dataSource: object[];
    }) => <div>
      {columns.map((column, index) => <div key={index}>
        <span>{column.title}</span>
        {dataSource.map((item, row) => <span key={row}>{column.render(
          column.dataIndex ? (item as Record<string, unknown>)[column.dataIndex] : undefined, item,
        )}</span>)}
      </div>)}
    </div>,
  };
});

const provider: ProviderItem = {
  alias: 'local-minio', type: 'minio', endpoint: 'localhost:9000', accessKey: '', secretKey: '', useSSL: false,
  bucket: 'existing-bucket', region: '', label: '本地对象存储',
};
const rule: RoutingRule = {
  name: '视频分流', targetProvider: 'local-minio',
  conditions: { extensions: ['mkv'], mimePrefixes: ['video/'], minFileSizeBytes: 0, maxFileSizeBytes: 1024 ** 2 },
};

it('updates the open storage settings using the same bucket and rule data', async () => {
  api.fetchProviders.mockResolvedValue({ providers: [provider], defaultProvider: provider.alias });
  api.fetchRoutingRules.mockResolvedValue([rule]);
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(<I18nProvider locale="zh-CN"><StorageSettings embedded /></I18nProvider>);
  });
  expect(JSON.stringify(view.toJSON())).toContain('存储桶');
  act(() => view.update(<I18nProvider locale="en-US"><StorageSettings embedded /></I18nProvider>));
  const output = JSON.stringify(view.toJSON());
  for (const text of ['Storage management', 'Bucket', 'Default', 'Routing rules', 'existing-bucket', '本地对象存储', '视频分流']) {
    expect(output).toContain(text);
  }
  expect(api.fetchProviders).toHaveBeenCalledOnce();
  expect(api.fetchRoutingRules).toHaveBeenCalledOnce();
  act(() => view.unmount());
});


it('refreshes the provider type option labels without replacing the edited type', async () => {
  api.fetchProviders.mockResolvedValue({ providers: [provider], defaultProvider: provider.alias });
  api.fetchRoutingRules.mockResolvedValue([rule]);
  const render = (locale: 'zh-CN' | 'en-US') => <I18nProvider locale={locale}><StorageSettings embedded /></I18nProvider>;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(render('zh-CN')); });
  act(() => view.root.findAllByType('button').find(button => button.children.includes('添加 Provider'))!.props.onClick());
  const select = view.root.findByType(CompactSelect);
  act(() => select.props.onChange('oss'));
  expect(select.props.optionList).toContainEqual({ key: 'oss', value: 'oss', label: '阿里云 OSS' });

  act(() => view.update(render('en-US')));
  expect(view.root.findByType(CompactSelect)).toBe(select);
  expect(select.props.value).toBe('oss');
  expect(select.props.optionList).toContainEqual({ key: 'oss', value: 'oss', label: 'Alibaba Cloud OSS' });
  expect(select.props.children).toBeUndefined();
  act(() => view.unmount());
});

it('keeps routing targets as provider aliases after the interface language changes', async () => {
  const archive = { ...provider, alias: 'cold-archive', label: '归档对象存储' };
  api.fetchProviders.mockResolvedValue({ providers: [provider, archive], defaultProvider: provider.alias });
  api.fetchRoutingRules.mockResolvedValue([]);
  const render = (locale: 'zh-CN' | 'en-US') => <I18nProvider locale={locale}><StorageSettings embedded /></I18nProvider>;
  let view!: ReactTestRenderer;
  await act(async () => { view = create(render('en-US')); });
  act(() => view.root.findAllByType('button').find(button => button.children.includes('Add rule'))!.props.onClick());
  const select = view.root.findByType(CompactSelect);
  expect(select.props.optionList.map((item: { value: string }) => item.value)).toEqual([provider.alias, archive.alias]);
  act(() => select.props.onChange(archive.alias));
  act(() => view.update(render('zh-CN')));
  expect(select.props.value).toBe(archive.alias);
  expect(select.props.optionList[1].label).toBe(archive.alias);
  act(() => view.unmount());
});
