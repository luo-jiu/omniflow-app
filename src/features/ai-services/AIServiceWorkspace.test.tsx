import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toast } from '@douyinfe/semi-ui';
import { I18nProvider } from '@/shared/i18n/react';
import { fetchAIServiceProfiles, saveAIServiceProfile } from './ai-service.api';
import AIServiceProfileEditor from './AIServiceProfileEditor';
import AIServiceWorkspace from './AIServiceWorkspace';

vi.mock('@douyinfe/semi-icons', () => ({ IconPlus: () => null, IconCrossStroked: () => null }));
vi.mock('@douyinfe/semi-ui', () => ({
  Button: 'button',
  Spin: () => null,
  Toast: { error: vi.fn(), success: vi.fn() },
}));
vi.mock('./ai-service.api', () => ({ fetchAIServiceProfiles: vi.fn(), saveAIServiceProfile: vi.fn() }));
vi.mock('./AIServiceProfileEditor', () => ({ default: () => null }));
vi.mock('./AIServiceProfileRow', () => ({ default: ({ profile }: { profile: { name: string } }) => <span>{profile.name}</span> }));

let view: TestRenderer.ReactTestRenderer;
afterEach(() => {
  act(() => view.unmount());
  vi.resetAllMocks();
});

function addButton() { return view.root.findByProps({ className: 'ai-service-add' }); }
function page(locale: 'zh-CN' | 'en-US') {
  return <I18nProvider locale={locale}><AIServiceWorkspace /></I18nProvider>;
}

describe('AI service settings availability', () => {
  it('does not offer to create an empty profile list after a failed read and retries in place', async () => {
    vi.mocked(fetchAIServiceProfiles)
      .mockRejectedValueOnce(new Error('private file details'))
      .mockRejectedValueOnce(new Error('still unavailable'))
      .mockResolvedValueOnce({
        activeProfileId: 'a',
        profiles: [{ id: 'a', name: 'Existing', providerType: 'local', baseUrl: 'http://localhost', createdAt: '', updatedAt: '', hasApiKey: false }],
      });
    await act(async () => { view = TestRenderer.create(page('zh-CN')); });
    expect(addButton().props.disabled).toBe(true);
    expect(view.root.findByProps({ role: 'alert' }).children.join('')).toContain('无法读取 AI 服务配置');
    expect(view.root.findAllByProps({ children: '还没有 AI 服务配置' })).toHaveLength(0);
    expect(Toast.error).not.toHaveBeenCalled();
    await act(async () => { view.root.findByProps({ children: '重试' }).props.onClick(); });
    expect(addButton().props.disabled).toBe(true);
    act(() => view.update(page('en-US')));
    expect(view.root.findByProps({ role: 'alert' }).children.join('')).toContain('Couldn’t read AI service settings');
    expect(fetchAIServiceProfiles).toHaveBeenCalledTimes(2);
    await act(async () => { view.root.findByProps({ children: 'Retry' }).props.onClick(); });
    expect(addButton().props.disabled).toBe(false);
    expect(view.root.findAllByProps({ role: 'alert' })).toHaveLength(0);
    expect(view.root.findByProps({ children: 'Existing' })).toBeDefined();
  });

  it('allows creation on a confirmed empty list and preserves the draft when saving fails', async () => {
    vi.mocked(fetchAIServiceProfiles).mockResolvedValueOnce({ activeProfileId: null, profiles: [] });
    vi.mocked(saveAIServiceProfile).mockRejectedValueOnce(new Error('Try again'));
    await act(async () => { view = TestRenderer.create(page('en-US')); });
    expect(view.root.findByProps({ className: 'ai-service-empty-title' }).children).toEqual(['No AI services configured']);
    expect(addButton().props.disabled).toBe(false);
    act(() => addButton().props.onClick());
    const editor = () => view.root.findByType(AIServiceProfileEditor).props;
    act(() => editor().onChange({ name: 'Draft' }));
    await act(async () => { await editor().onSave(); });
    expect(Toast.error).toHaveBeenCalledWith('Try again');
    expect(editor().draft.name).toBe('Draft');
    expect(editor().saving).toBe(false);
    vi.mocked(saveAIServiceProfile).mockResolvedValueOnce({
      activeProfileId: 'a',
      profiles: [{ id: 'a', name: 'Draft', providerType: 'local', baseUrl: 'http://localhost', createdAt: '', updatedAt: '', hasApiKey: false }],
    });
    await act(async () => { await editor().onSave(); });
    expect(Toast.success).toHaveBeenCalledWith('AI service created');
    expect(view.root.findAllByType(AIServiceProfileEditor)).toHaveLength(0);
    expect(view.root.findByProps({ children: 'Draft' })).toBeDefined();
  });
});
