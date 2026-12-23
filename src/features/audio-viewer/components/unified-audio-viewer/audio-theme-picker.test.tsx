import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioThemePicker } from './audio-theme-picker';
import { useAudioPlayerTheme } from './audio-theme-preferences';

function Player() {
  const [theme, setTheme] = useAudioPlayerTheme();
  return <AudioThemePicker theme={theme} onChange={setTheme} />;
}

let renderer: TestRenderer.ReactTestRenderer;
const themes = () => renderer.root.findAllByType('button')
  .filter(item => item.props.role === 'menuitemradio');
const selected = () => themes().filter(item => item.props['aria-checked'])
  .map(item => item.props['data-theme-option']);
const toggles = () => renderer.root.findAllByType('button')
  .filter(item => item.props.role === 'menuitemcheckbox');

afterEach(() => {
  act(() => renderer.unmount());
  vi.unstubAllGlobals();
});

describe('audio playback theme', () => {
  it('shares the selection across players and remembers motion separately on remount', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: values.get.bind(values), setItem: values.set.bind(values) });
    act(() => { renderer = TestRenderer.create(<><Player /><Player /></>); });

    expect(selected()).toEqual(['cover', 'cover']);
    expect(toggles().map(item => item.props['aria-checked'])).toEqual([true, true]);
    act(() => themes()[1].props.onClick());
    act(() => toggles()[1].props.onClick());
    expect(selected()).toEqual(['vinyl', 'vinyl']);
    expect(toggles().map(item => item.props['aria-checked'])).toEqual([false, false]);

    act(() => renderer.unmount());
    act(() => { renderer = TestRenderer.create(<Player />); });
    expect(selected()).toEqual(['vinyl']);
    expect(toggles()[0].props['aria-checked']).toBe(false);
  });

  it('ignores unsupported values and responds to changes from another window', () => {
    const host = new EventTarget();
    vi.stubGlobal('window', host);
    const getItem = vi.fn().mockReturnValue('unknown');
    vi.stubGlobal('localStorage', { getItem });
    act(() => { renderer = TestRenderer.create(<Player />); });
    expect(selected()).toEqual(['cover']);
    expect(toggles()[0].props['aria-checked']).toBe(true);

    const key = 'app-audio-player-theme';
    getItem.mockImplementation(name => name === key ? 'lyrics' : null);
    act(() => { host.dispatchEvent(Object.assign(new Event('storage'), { key })); });
    expect(selected()).toEqual(['lyrics']);
  });
});
