import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import App from './App';

const { debug, error, enabled } = vi.hoisted(() => ({ debug: vi.fn(), error: vi.fn(), enabled: vi.fn() }));
vi.mock('@/utils/runtimeLogger', () => ({ runtimeLogger: { debug, error }, isRuntimeLogEnabled: enabled }));
vi.mock('react-router-dom', () => ({ useRoutes: () => null }));
vi.mock('@/router', () => ({ default: [] }));
vi.mock('@/layouts/MainLayout', () => ({ default: 'main' }));
vi.mock('@/contexts/AuthContext', () => ({ AuthProvider: 'auth' }));
vi.mock('@/contexts/ThemeContext', () => ({ ThemeProvider: 'theme' }));
vi.mock('@/features/user/preferences/UserPreferencesBootstrap', () => ({ default: () => null }));
vi.mock('@/features/user/preferences/SyncedUserPreferencesProvider', () => ({ default: 'preferences' }));
vi.mock('@/features/file-viewer/components/floating-mini-video-player', () => ({ default: () => null }));
vi.mock('@/features/tool-workspace/retained-workspace-store', () => ({
  getRetainedToolWorkspaces: () => [], subscribeToolWorkspaces: () => () => {},
}));
vi.mock('@/features/library-workspace/AgentLibraryRunLifecycle', () => ({ default: () => null }));
vi.mock('@/features/chrome-collector/ChromeCollector', () => ({ default: () => null }));
vi.mock('@/shared/i18n/react', () => ({ I18nProvider: 'i18n' }));
vi.mock('@/shared/i18n/SemiI18nProvider', () => ({ SemiI18nProvider: 'semi' }));
vi.mock('@/features/user/preferences/app-language', () => ({ useAppLanguage: () => 'en-US' }));
vi.mock('@/service/i18n/desktop-language.api', () => ({ publishDesktopLanguage: vi.fn() }));
vi.mock('@/features/resource-monitor/services/resource-monitor-runtime', () => ({}));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });

it.each([
  { logs: false, fail: false },
  { logs: true, fail: false },
  { logs: true, fail: true },
])('requests startup diagnostics only when enabled, logs=$logs fail=$fail', async ({ logs, fail }) => {
  enabled.mockReturnValue(logs);
  const getStaticData = vi.fn(async () => {
    if (fail) throw new Error('fixture');
    return { totalStorage: 1, cpuModel: 'fixture', totalMemoryGB: 2 };
  });
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  vi.stubGlobal('document', { documentElement: {} });
  vi.stubGlobal('window', { electronAPI: { getStaticData }, addEventListener, removeEventListener });

  for (let i = 0; i < 2; i++) {
    let view!: ReactTestRenderer;
    await act(async () => { view = create(<App />); });
    await act(async () => { view.unmount(); });
  }
  expect(getStaticData).toHaveBeenCalledTimes(logs ? 2 : 0);
  expect(debug).toHaveBeenCalledTimes(logs && !fail ? 6 : 0);
  expect(error).toHaveBeenCalledTimes(logs && fail ? 2 : 0);
  expect(removeEventListener.mock.calls).toEqual(addEventListener.mock.calls);
});
