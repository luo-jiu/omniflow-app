import { expect, it } from 'vitest';
import { preferredSubtitleTrack, subtitleTrackLabel, type EmbeddedSubtitleTrack } from './video-tracks';

function track(index: number, language: string, title = ''): EmbeddedSubtitleTrack {
  return { index, language, title, codec: 'subrip', supported: true, isDefault: false, forced: false };
}

it('prefers the UI language and distinguishes repeated labels without relying on default flags', () => {
  const list = [track(2, 'eng'), track(5, 'zho', '繁體中文'), track(7, 'zho', '繁體中文'), track(9, 'chi', '简体中文')];
  expect(preferredSubtitleTrack(list, 'zh-CN')?.index).toBe(9);
  expect(preferredSubtitleTrack(list, 'en-US')?.index).toBe(2);
  expect(subtitleTrackLabel(list[1], 'zh-CN')).not.toBe(subtitleTrackLabel(list[2], 'zh-CN'));
  expect(subtitleTrackLabel(list[0], 'zh-CN')).toContain('英语');
});

it('skips bitmap tracks, prefers full subtitles and handles invalid labels', () => {
  const bitmap = { ...track(0, 'zh'), supported: false };
  const forced = { ...track(1, 'eng'), forced: true, isDefault: true };
  const plain = track(2, 'en');
  expect(preferredSubtitleTrack([bitmap, forced, plain], 'en-US')).toBe(plain);
  expect(preferredSubtitleTrack([bitmap], 'zh-CN')).toBeUndefined();
  expect(subtitleTrackLabel(track(3, '???'), 'en-US')).toContain('#3');
  expect(subtitleTrackLabel(track(4, 'en-x-info'), 'zh-CN')).toBe('英语 · #4');
});
