import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDebouncedTagKeyword } from './useLibraryTagPage';

describe('file label result keywords', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  afterEach(() => { act(() => renderer?.unmount()); vi.useRealTimers(); });

  it('debounces typing and cancels the timer on unmount', async () => {
    vi.useFakeTimers();
    let keyword = '';
    function Search({ value }: { value: string }) { keyword = useDebouncedTagKeyword(value); return null; }
    act(() => { renderer = TestRenderer.create(<Search value="" />); });
    act(() => renderer!.update(<Search value="日" />));
    act(() => { vi.advanceTimersByTime(200); });
    act(() => renderer!.update(<Search value="日语" />));
    act(() => { vi.advanceTimersByTime(249); });
    expect(keyword).toBe('');
    act(() => { vi.advanceTimersByTime(1); });
    expect(keyword).toBe('日语');
    act(() => renderer!.unmount());
    expect(vi.getTimerCount()).toBe(0);
  });
});
