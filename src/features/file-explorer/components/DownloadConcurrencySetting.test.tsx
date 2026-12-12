import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { CompactSelect } from '@/components/ui/compact-select';
import { I18nProvider } from '@/shared/i18n/react';
import DownloadConcurrencySetting from './DownloadConcurrencySetting';

vi.mock('@/components/ui/compact-select', () => ({ CompactSelect: () => null }));

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it('shares the 1–10 download limit across settings views, language changes and remounts', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const settings = (locale: 'zh-CN' | 'en-US') => (
    <I18nProvider locale={locale}>
      <DownloadConcurrencySetting />
      <DownloadConcurrencySetting />
    </I18nProvider>
  );
  const controls = () => view.root.findAllByType(CompactSelect);
  const selected = () => controls().map(control => control.props.value);
  const label = () => view.root.findByProps({ id: controls()[0].props['aria-labelledby'] }).children[0];

  act(() => { view = create(settings('zh-CN')); });
  expect(label()).toBe('下载并发数');
  expect(selected()).toEqual([3, 3]);
  expect(controls()[0].props.optionList).toEqual(
    Array.from({ length: 10 }, (_, index) => ({ value: index + 1, label: String(index + 1) })),
  );
  act(() => controls()[0].props.onChange(10));
  expect(selected()).toEqual([10, 10]);
  act(() => view.update(settings('en-US')));
  expect(label()).toBe('Concurrent downloads');
  expect(selected()).toEqual([10, 10]);
  act(() => controls()[1].props.onChange(1));
  act(() => view.unmount());
  act(() => { view = create(settings('zh-CN')); });
  expect(selected()).toEqual([1, 1]);
});
