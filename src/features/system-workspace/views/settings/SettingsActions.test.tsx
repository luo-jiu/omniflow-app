import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { getTranslator } from '@/shared/i18n';
import { ChromeBookmarkImportSetting, ManagementSetting } from './SettingsActions';

const { save, toast, language } = vi.hoisted(() => ({
  save: vi.fn(), toast: { success: vi.fn(), error: vi.fn() }, language: vi.fn(),
}));
vi.mock('@/features/embedded-browser/services/browser-bookmark.api', () => ({ importBrowserBookmarks: save }));
vi.mock('@/features/user/preferences/app-language', () => ({ getCurrentAppLanguage: language }));
vi.mock('@douyinfe/semi-ui', () => ({ Button: 'button', Toast: toast }));

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view.unmount());
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it('leaves management navigation to the host', () => {
  const open = vi.fn();
  act(() => { view = create(<ManagementSetting title="Title" description="Detail" onManage={open} />); });
  view.root.findByType('button').props.onClick();
  expect(open).toHaveBeenCalledOnce();
});

it('keeps bookmark sources distinct, ignores cancellation and reports in the current language', async () => {
  const content = JSON.stringify({ roots: { other: { children: [{ name: 'A', url: 'https://example.invalid' }] } } });
  const file = vi.fn().mockResolvedValueOnce({ canceled: true }).mockResolvedValue({ content });
  vi.stubGlobal('window', { electronAPI: {
    openTextFile: file, readLocalChromeBookmarks: async () => ({ content, filePath: '/fixture/local' }),
  } });
  save.mockResolvedValueOnce({ importedCount: 2 }).mockRejectedValueOnce(new Error('offline'));
  language.mockReturnValue('zh-CN');
  act(() => { view = create(<ChromeBookmarkImportSetting />); });
  const [local, choose] = view.root.findAllByType('button');
  await act(async () => { choose.props.onClick(); });
  expect(save).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();

  await act(async () => { local.props.onClick(); language.mockReturnValue('en-US'); });
  expect(toast.success).toHaveBeenCalledWith(getTranslator('en-US')('shell.settings.bookmarksImported', { count: 2 }));
  await act(async () => { choose.props.onClick(); });
  expect(toast.error).toHaveBeenCalledWith(getTranslator('en-US')('shell.settings.importFailed'));
  expect(save.mock.calls.map(([input]) => input.source)).toEqual(['chrome-local:/fixture/local', 'chrome-file:selected-file']);
});
