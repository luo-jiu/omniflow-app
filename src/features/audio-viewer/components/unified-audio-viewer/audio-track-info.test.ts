import { describe, expect, it } from 'vitest';
import { describeAudioCard } from './audio-track-info';
import { buildBareAudioCard, filterAudioArchiveRows } from './audio-viewer-content';

const folder = { ...buildBareAudioCard(1, '秋殇别恋')!, mediaNodeId: 2 };

describe('audio credits', () => {
  it('uses embedded and lyric tags field by field, retaining the source for search and menus', () => {
    const source = buildBareAudioCard(1, '录音.ogg')!;
    const card = describeAudioCard(source, {
      embedded: { title: '潮汐来信', artist: '许青川 / 林汐 / 许青川' },
      lyrics: { title: '旧标题', artist: '旧歌手', album: '晴空电台' },
    }, 'zh-CN');
    expect(card).toMatchObject({ title: '潮汐来信', sourceTitle: '录音.ogg', artist: '许青川、林汐', album: '晴空电台' });
    expect(filterAudioArchiveRows([card], '录音', '音乐')).toHaveLength(1);
    expect(source.title).toBe('录音.ogg');
  });

  it('recognizes the folder title in a compact Ogg file name and a reversed QRC name', () => {
    const file = { mediaFileName: '洛天依,言和-秋殇别恋.ogg' };
    expect(describeAudioCard(folder, file, 'zh-CN').artist).toBe('洛天依、言和');
    expect(describeAudioCard(folder, { ...file, lyrics: { artist: '洛天依 言和' } }, 'en-US').artist).toBe('洛天依, 言和');
    expect(describeAudioCard(folder, {
      subtitleFileName: '秋殇别恋 - 洛天依,言和 [105587795].qrc.xml',
    }, 'zh-CN').artist).toBe('洛天依、言和');
  });

  it('ignores placeholder tags and keeps spaces and punctuation within a band name', () => {
    expect(describeAudioCard(folder, {
      embedded: { artist: 'Unknown Artist', album: '未知专辑' },
      lyrics: { artist: 'AC/DC / The Who', album: 'Live' },
    }, 'en-US')).toMatchObject({ artist: 'AC/DC, The Who', album: 'Live' });
    expect(describeAudioCard(buildBareAudioCard(1, '林汐 - 夏夜.ogg')!, undefined, 'zh-CN'))
      .toMatchObject({ title: '夏夜', artist: '林汐' });
  });

  it.each(['a-small-step.wav', '2026-01-01.mp3', '01 - 片头.ogg', '录音.flac'])('keeps ambiguous file names intact: %s', name => {
    const card = describeAudioCard(buildBareAudioCard(1, name)!, { subtitleFileName: 'track02.qrc.xml' }, 'zh-CN');
    expect(card.title).toBe(name);
    expect(card.artist).toBeUndefined();
  });
});
