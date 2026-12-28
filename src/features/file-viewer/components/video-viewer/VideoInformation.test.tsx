import { act, create } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import { VideoInformation } from './VideoInformation';
import { useVideoMetadata } from './use-video-metadata';

afterEach(() => vi.unstubAllGlobals());

it('reads a retained player, updates on resize, and never carries details into a new source', () => {
  vi.stubGlobal('HTMLMediaElement', { HAVE_METADATA: 1 });
  const player = Object.assign(new EventTarget(), {
    videoWidth: 1920, videoHeight: 800, duration: 73, readyState: 2, src: 'one',
    getAttribute() { return this.src; },
  });
  const ref = { current: player as unknown as HTMLVideoElement };
  let result!: ReturnType<typeof useVideoMetadata>;
  function Probe({ url }: { url: string }) {
    result = useVideoMetadata(ref, url);
    return null;
  }
  const view = create(<></>);
  act(() => view.update(<Probe url="one" />));
  expect(result).toMatchObject({ width: 1920, height: 800, duration: 73 });
  player.videoWidth = 1600;
  act(() => { player.dispatchEvent(new Event('resize')); });
  expect(result.width).toBe(1600);
  act(() => view.update(<Probe url="two" />));
  act(() => { player.dispatchEvent(new Event('loadedmetadata')); });
  expect(result).toMatchObject({ width: 0, height: 0, duration: 0 });
  Object.assign(player, { src: 'two', videoWidth: 600, videoHeight: 800, duration: Infinity });
  act(() => { player.dispatchEvent(new Event('loadedmetadata')); });
  expect(result).toMatchObject({ width: 600, height: 800, duration: 0 });
  player.duration = 82;
  act(() => { player.dispatchEvent(new Event('durationchange')); });
  expect(result.duration).toBe(82);
  player.readyState = 0;
  act(() => { player.dispatchEvent(new Event('emptied')); });
  expect(result).toMatchObject({ width: 0, height: 0, duration: 0 });
  act(() => view.unmount());
});

it('shows only known details and labels the source audio separately from playback output', () => {
  const view = create(<I18nProvider locale="zh-CN">
    <VideoInformation width={3840} height={1600} duration="01:01:29" videoCodec="hevc" frameRate={23.976}
      audioCodec="eac3" audioChannels={6} />
  </I18nProvider>);
  const values = () => view.root.findAllByType('dd').map(node => node.children.join(''));
  expect(values()).toEqual(['3840 × 1600', '01:01:29', 'HEVC', '23.976 fps', 'EAC3 · 6 声道']);
  act(() => view.update(<I18nProvider locale="en-US">
    <VideoInformation width={1280} height={720} duration={null} audioChannels={1} />
  </I18nProvider>));
  expect(values()).toEqual(['1280 × 720', '1 channel']);
  act(() => view.update(<VideoInformation width={0} height={0} duration={null} />));
  expect(view.toJSON()).toBeNull();
  act(() => view.unmount());
});
