import { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useI18n } from '@/shared/i18n/react';
import type { DesktopLanguageSnapshot } from '@/service/i18n/desktop-language.api';
import { OverlayLanguageBridge } from './OverlayLanguageBridge';

vi.mock('@douyinfe/semi-ui', () => ({ LocaleProvider: ({ children }: React.PropsWithChildren) => children }));
afterEach(() => vi.unstubAllGlobals());

it('awaits the initial host language, then changes locale without remounting the active content', () => {
  let receive!: (snapshot: DesktopLanguageSnapshot) => void;
  const stop = vi.fn();
  const html = { lang: 'zh-CN' };
  vi.stubGlobal('document', { documentElement: html });
  vi.stubGlobal('window', { electronLanguage: { observe: (listener: typeof receive) => { receive = listener; return stop; } } });

  function Draft() {
    const { locale } = useI18n();
    const [value, setValue] = useState('');
    return <input aria-label={locale} value={value} onChange={event => setValue(event.target.value)} />;
  }

  let view!: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(<OverlayLanguageBridge><Draft /></OverlayLanguageBridge>); });
  expect(view.toJSON()).toBeNull();
  act(() => receive({ locale: 'en-US', revision: 1 }));
  expect(html.lang).toBe('en-US');
  expect(view.root.findByType('input').props['aria-label']).toBe('en-US');
  act(() => view.root.findByType('input').props.onChange({ target: { value: '中文文件.txt' } }));
  act(() => receive({ locale: 'zh-CN', revision: 2 }));
  expect(html.lang).toBe('zh-CN');
  expect(view.root.findByType('input').props).toMatchObject({ value: '中文文件.txt', 'aria-label': 'zh-CN' });
  act(() => view.unmount());
  expect(stop).toHaveBeenCalledOnce();
});
