import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { ROUNDED_OUTLINE_PATHS } from '@/shared/rounded-outline-icons';
import type { MediaEntry } from '@/contexts/media-registry.context';
import MediaHubPopover from '.';

vi.mock('@douyinfe/semi-icons', () => ({ IconMusic: () => null, IconVideoStroked: () => null, IconExternalOpenStroked: () => null }));

const entry: MediaEntry = {
  entryId: 'audio', tabId: 'audio-tab', libraryId: 3, kind: 'audio',
  title: 'Sample', artist: 'Artist', isPlaying: false,
};

afterEach(() => vi.unstubAllGlobals());

it.each([['zh-CN', '音乐'], ['en-US', 'Music']] as const)('shares the same metadata row for lyrics and the paused music label (%s)', (locale, music) => {
  vi.stubGlobal('window', { requestAnimationFrame: vi.fn(), cancelAnimationFrame: vi.fn() });
  const render = (isPlaying: boolean, lyricLine?: string) => (
    <I18nProvider locale={locale}>
      <MediaHubPopover entries={[{ ...entry, isPlaying, lyricLine }]} onActivate={vi.fn()} />
    </I18nProvider>
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  act(() => { viewer = TestRenderer.create(render(true, 'First line')); });
  const meta = viewer.root.findByProps({ className: 'meta' });
  expect(meta.children).toEqual(['First line']);
  expect(viewer.root.findAllByProps({ className: 'lyric-line' })).toHaveLength(0);
  act(() => viewer.update(render(false, 'First line')));
  expect(meta.children).toEqual([music]);
  expect(meta.props.title).toBe(music);
  act(() => viewer.update(render(false, 'Next line')));
  expect(meta.children).toEqual([music]);
  act(() => viewer.update(render(true, 'Next line')));
  expect(meta.children).toEqual(['Next line']);
  expect(meta.props.title).toBe('Next line');
  act(() => viewer.update(render(true)));
  expect(meta.children).toEqual(['Artist']);
  act(() => viewer.unmount());
});

it('keeps the same rounded controls for both ends of a queue and standalone media', () => {
  vi.stubGlobal('window', { requestAnimationFrame: vi.fn(), cancelAnimationFrame: vi.fn() });
  const controls = {
    previousTrack: vi.fn(), nextTrack: vi.fn(), play: vi.fn(), pause: vi.fn(), dismiss: vi.fn(), seek: vi.fn(),
  };
  const activate = vi.fn();
  const entries: MediaEntry[] = [
    { ...entry, hasNextTrack: true },
    { ...entry, entryId: 'last', hasPreviousTrack: true, isPlaying: true },
    { ...entry, entryId: 'page', source: 'browser', kind: 'video', artist: undefined },
  ];
  let viewer!: TestRenderer.ReactTestRenderer;
  act(() => {
    viewer = TestRenderer.create(<I18nProvider locale="en-US">
      <MediaHubPopover entries={entries} controls={controls} onActivate={activate} />
    </I18nProvider>);
  });
  const buttons = viewer.root.findAllByProps({ className: 'transport' }).map(row => row.findAllByType('button'));
  const dismissButtons = viewer.root.findAllByProps({ className: 'dismiss-btn' });
  expect(buttons).toHaveLength(3);
  expect(dismissButtons).toHaveLength(entries.length);
  for (const [i, row] of buttons.entries()) {
    expect(row.map(button => button.props['aria-label'])).toEqual([
      'Previous track', i === 1 ? 'Pause' : 'Play', 'Next track', 'Return to player',
    ]);
    expect(dismissButtons[i].props['aria-label']).toBe('Remove from media controls');
    expect([row[0].props.disabled, row[2].props.disabled]).toEqual([i !== 1, i !== 0]);
    const paths = row.slice(0, 3).map(button => button.findAllByType('path').map(path => path.props.d));
    expect(paths).toEqual([
      ROUNDED_OUTLINE_PATHS.rewind, ROUNDED_OUTLINE_PATHS[i === 1 ? 'pause' : 'play'], ROUNDED_OUTLINE_PATHS['fast-forward'],
    ]);
  }
  expect(JSON.stringify(viewer.toJSON())).not.toMatch(/"(Paused|Playing)"/);
  buttons[0][1].props.onClick();
  buttons[0][2].props.onClick();
  buttons[1][0].props.onClick();
  buttons[1][1].props.onClick();
  buttons[2][3].props.onClick();
  dismissButtons[2].props.onClick();
  expect(controls.play).toHaveBeenCalledWith('audio');
  expect(controls.nextTrack).toHaveBeenCalledWith('audio');
  expect(controls.previousTrack).toHaveBeenCalledWith('last');
  expect(controls.pause).toHaveBeenCalledWith('last');
  expect(activate).toHaveBeenCalledWith(entries[2]);
  expect(controls.dismiss).toHaveBeenCalledWith('page');
  act(() => viewer.unmount());
});

it('scrolls only overflowing titles, without restarting when progress changes', () => {
  let resize!: () => void;
  const disconnect = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect = disconnect;
  });
  const cancel = vi.fn();
  const text = { offsetWidth: 65, parentElement: { clientWidth: 112 }, animate: vi.fn(() => ({ cancel })) };
  const render = (currentTime: number) => <MediaHubPopover entries={[{ ...entry, currentTime }]} onActivate={vi.fn()} />;
  let viewer!: TestRenderer.ReactTestRenderer;
  act(() => { viewer = TestRenderer.create(render(0), { createNodeMock: () => text }); });
  resize();
  expect(text.animate).not.toHaveBeenCalled();
  text.offsetWidth = 145;
  resize();
  expect(text.animate).toHaveBeenCalledWith(
    expect.arrayContaining([{ transform: 'translateX(-45px)' }]), expect.objectContaining({ direction: 'alternate' }),
  );
  act(() => viewer.update(render(3)));
  expect(cancel).not.toHaveBeenCalled();
  text.parentElement.clientWidth = 157;
  resize();
  expect(cancel).toHaveBeenCalledOnce();
  expect(text.animate).toHaveBeenCalledOnce();
  act(() => viewer.unmount());
  expect(disconnect).toHaveBeenCalledOnce();
});
