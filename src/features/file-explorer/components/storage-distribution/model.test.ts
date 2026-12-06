import { describe, expect, it } from 'vitest';
import { buildStorageDistribution } from './model';

describe('buildStorageDistribution', () => {
  it('groups each provider’s buckets and orders providers by file size', () => {
    const buckets = [
      { provider: 'local', bucket: 'media', fileCount: 2, totalBytes: 100, unknownSizeFileCount: 0 },
      { provider: 'win', bucket: 'media', fileCount: 1, totalBytes: 200, unknownSizeFileCount: 0 },
      { provider: 'win', bucket: 'archive', fileCount: 1, totalBytes: 100, unknownSizeFileCount: 0 },
    ];
    expect(buildStorageDistribution(buckets)).toEqual({
      providers: [
        { provider: 'win', buckets: [buckets[1], buckets[2]], fileCount: 2, totalBytes: 300, unknownSizeFileCount: 0, percent: 75 },
        { provider: 'local', buckets: [buckets[0]], fileCount: 2, totalBytes: 100, unknownSizeFileCount: 0, percent: 25 },
      ],
      totalBytes: 400,
      unknownSizeFileCount: 0,
    });
  });

  it('apportions the last tenth of a percent when three providers have equal size', () => {
    const buckets = ['c', 'a', 'b'].map(provider => ({
      provider, bucket: 'media', fileCount: 1, totalBytes: 1, unknownSizeFileCount: 0,
    }));
    const { providers } = buildStorageDistribution(buckets);
    expect(providers.map(({ provider, percent }) => [provider, percent])).toEqual([
      ['a', 33.4], ['b', 33.3], ['c', 33.3],
    ]);
  });

  it('distinguishes empty folders from folders with zero-byte files', () => {
    expect(buildStorageDistribution([])).toEqual({ providers: [], totalBytes: 0, unknownSizeFileCount: 0 });
    const emptyFile = { provider: 'win', bucket: 'empty', fileCount: 1, totalBytes: 0, unknownSizeFileCount: 0 };
    expect(buildStorageDistribution([emptyFile]).providers[0]).toMatchObject({ fileCount: 1, percent: null });
    const nonemptyFile = { ...emptyFile, provider: 'local', totalBytes: 15 };
    expect(buildStorageDistribution([emptyFile, nonemptyFile]).providers.map(row => row.percent)).toEqual([100, 0]);
  });

  it('keeps files without a recorded provider and omits all shares when any size is unknown', () => {
    const buckets = [
      { provider: 'local', bucket: 'media', fileCount: 3, totalBytes: 500, unknownSizeFileCount: 0 },
      { provider: '', bucket: '', fileCount: 2, totalBytes: 9, unknownSizeFileCount: 1 },
    ];
    const { providers, unknownSizeFileCount, totalBytes } = buildStorageDistribution(buckets);
    expect(providers.map(row => row.percent)).toEqual([null, null]);
    expect(providers[1]).toMatchObject({ provider: '', fileCount: 2, totalBytes: 9, unknownSizeFileCount: 1 });
    expect(unknownSizeFileCount).toBe(1);
    expect(totalBytes).toBe(509);
  });
});
