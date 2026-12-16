import { expect, it } from 'vitest';
import { automaticTransferBufferMiB, isTransferBufferMiB } from './browser-transfer-buffer';

it.each([
  [0, 64], [4, 64], [8, 64], [15.8, 128], [24, 192],
  [32, 256], [48, 384], [64, 512], [128, 512],
])('derives a stable aligned ceiling for %s GiB of physical memory', (gib, expected) => {
  const value = automaticTransferBufferMiB(Math.floor(gib * 1024 ** 3));
  expect(value).toBe(expected);
  expect(isTransferBufferMiB(value)).toBe(true);
});
