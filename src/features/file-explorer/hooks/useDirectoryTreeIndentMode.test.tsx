import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { setDirectoryTreeIndentMode, useDirectoryTreeIndentMode } from './useDirectoryTreeIndentMode';

function Reader() {
  return <span>{useDirectoryTreeIndentMode()}</span>;
}

let view: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
});

it('keeps mounted trees in sync and restores the selection when reopened', () => {
  const values = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => { values.set(key, value); });
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem });
  const events = new EventTarget();
  vi.stubGlobal('window', events);

  const modes = () => view!.root.findAllByType('span').map(span => span.children[0]);
  act(() => { view = create(<><Reader /><Reader /></>); });
  expect(modes()).toEqual(['fixed-shallow', 'fixed-shallow']);
  act(() => setDirectoryTreeIndentMode('uniform'));
  expect(modes()).toEqual(['uniform', 'uniform']);
  const [storageKey] = setItem.mock.calls[0];
  expect(values.get(storageKey)).toBe('uniform');

  act(() => view!.unmount());
  act(() => { view = create(<Reader />); });
  expect(modes()).toEqual(['uniform']);

  function externalChange(key: string | null) {
    act(() => { events.dispatchEvent(Object.assign(new Event('storage'), { key })); });
  }
  values.set(storageKey, 'obsolete');
  externalChange(storageKey);
  expect(modes()).toEqual(['fixed-shallow']);
  values.set(storageKey, 'uniform');
  externalChange(storageKey);
  expect(modes()).toEqual(['uniform']);
  values.clear();
  externalChange(null);
  expect(modes()).toEqual(['fixed-shallow']);
});
