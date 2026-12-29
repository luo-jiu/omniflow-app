import { describe, expect, it } from 'vitest';
import {
  audioCardActivity,
  buildBareAudioCard,
  buildSingleAudioFolderContent,
  filterAudioArchiveRows,
  resolveAudioViewerMode,
} from './audio-viewer-content';

describe('audioCardActivity', () => {
  const card = { ...buildBareAudioCard(12, 'Garden')!, mediaNodeId: 22, durationSeconds: 180 };
  const progress = { workId: 12, itemId: 22, version: 'v', clearVersion: 0, touched: 1, anchor: { kind: 'audio' as const, seconds: 45 } };

  it('uses the work and the actual track for both directories and direct files', () => {
    expect(audioCardActivity(card, progress)).toBe(progress);
    const direct = { ...progress, itemId: 12 };
    expect(audioCardActivity({ ...card, mediaNodeId: 12 }, direct)).toBe(direct);
    expect(audioCardActivity(card, { ...progress, workId: 55 })).toBeUndefined();
    expect(audioCardActivity(card)).toBeUndefined();
  });

  it('preserves work status without advertising an unusable or replaced position', () => {
    for (const stale of [
      { ...progress, itemId: 21 },
      { ...progress, anchor: { kind: 'video' as const, seconds: 30 } },
      ...[0, NaN, 180].map(seconds => ({ ...progress, anchor: { ...progress.anchor, seconds } })),
    ]) {
      expect(audioCardActivity(card, stale)).toEqual({ ...stale, anchor: undefined });
    }
  });
});

describe('filterAudioArchiveRows', () => {
  it('retains playlist positions and card identity while matching the displayed fields', () => {
    const first = { ...buildBareAudioCard(1, '长夜')!, artist: '小雨', album: '入夜' };
    const second = buildBareAudioCard(2, 'Night Flight')!;
    const third = buildBareAudioCard(3, '白昼')!;
    const cards = [first, second, third];
    expect(filterAudioArchiveRows(cards, ' ｎｉｇｈｔ ', '深夜歌单')).toEqual([{ card: second, index: 1 }]);
    expect(filterAudioArchiveRows(cards, ' ｎｉｇｈｔ ', '深夜歌单')[0].card).toBe(second);
    expect(filterAudioArchiveRows(cards, '深夜', '深夜歌单').map(row => row.index)).toEqual([0, 1, 2]);
    expect(filterAudioArchiveRows(cards, '小雨', '深夜歌单')).toEqual([{ card: first, index: 0 }]);
    expect(filterAudioArchiveRows(cards, '入夜', '深夜歌单')).toEqual([{ card: first, index: 0 }]);
    expect(filterAudioArchiveRows(cards, '未知艺术家', '深夜歌单')).toEqual([]);
    expect(filterAudioArchiveRows(cards, '无匹配', '深夜歌单')).toEqual([]);
  });
});

describe('resolveAudioViewerMode', () => {
  it('distinguishes archive, folder, and bare audio entry URLs', () => {
    expect(resolveAudioViewerMode('audio-archive://library/2/node/10')).toBe('archive');
    expect(resolveAudioViewerMode('audio-folder://library/2/node/11')).toBe('folder');
    expect(resolveAudioViewerMode('https://storage.test/song.flac')).toBe('bare');
  });
});

describe('buildBareAudioCard', () => {
  it('uses the file node and file name without cover or lyrics', () => {
    expect(buildBareAudioCard(21, 'song.flac')).toEqual({
      id: 21,
      mediaNodeId: 21,
      title: 'song.flac',
      sortOrder: 0,
      coverNodeId: null,
      coverUrl: null,
      subtitleCount: 0,
      durationSeconds: null,
    });
  });

  it('rejects an invalid file node id', () => {
    expect(buildBareAudioCard(0, 'song.flac')).toBeNull();
  });
});

describe('buildSingleAudioFolderContent', () => {
  it('maps a normal AUDIO folder to one playable card with cover and lyrics', () => {
    const content = buildSingleAudioFolderContent({
      folderNodeId: 10,
      libraryId: 2,
      title: '晚风',
      children: [
        { id: 11, name: '.hidden', ext: 'mp3', type: 'file' },
        { id: 12, name: 'track', ext: 'flac', type: 'file' },
        { id: 13, name: 'cover', ext: 'jpg', type: 'file' },
        { id: 14, name: 'track', ext: 'lrc', type: 'file', sortOrder: 3 },
      ],
    });

    expect(content?.card).toEqual({
      id: 10,
      mediaNodeId: 12,
      mediaFileName: 'track',
      title: '晚风',
      sortOrder: 0,
      coverNodeId: 13,
      coverUrl: null,
      subtitleCount: 1,
      durationSeconds: null,
    });
    expect(content?.subtitleSources).toEqual([{
      id: 'library:2:14',
      sourceType: 'library',
      fileName: 'track.lrc',
      nodeId: 14,
      libraryId: 2,
      sortOrder: 3,
    }]);
  });

  it('returns null when the folder has no playable audio', () => {
    const content = buildSingleAudioFolderContent({
      folderNodeId: 10,
      libraryId: 2,
      title: '只有封面',
      children: [
        { id: 13, name: 'cover', ext: 'png', type: 'file' },
      ],
    });

    expect(content).toBeNull();
  });
});
