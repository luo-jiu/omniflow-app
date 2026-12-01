import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { useBuiltInMenuMode } from '@/features/file-explorer/hooks/useBuiltInMenuMode';
import BuiltInMenuSetting from './BuiltInMenuSetting';

vi.mock('@douyinfe/semi-ui', () => ({
  Switch: ({ checked, onChange }: { checked: boolean; onChange: (next: boolean) => void }) => (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} />
  ),
}));

function MenuConsumer() {
  return <output>{useBuiltInMenuMode()}</output>;
}

let view: ReactTestRenderer;
afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it('toggles the live tree menu and restores its mode when settings reopen', () => {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  function open() {
    act(() => { view = create(<><BuiltInMenuSetting /><MenuConsumer /></>); });
  }
  const toggle = () => view.root.findByType('button');
  const mode = () => view.root.findByType('output').children[0];
  open();
  expect(mode()).toBe('submenu');
  act(() => toggle().props.onClick());
  expect(mode()).toBe('inline');
  act(() => view.unmount());
  open();
  expect(toggle().props['aria-checked']).toBe(true);
  act(() => toggle().props.onClick());
  expect(mode()).toBe('submenu');
});
