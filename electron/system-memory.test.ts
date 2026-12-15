import { expect, it } from 'vitest';
import { lowAvailableMemory } from './system-memory';

it('does not confuse page caches with exhausted memory', () => {
  const system = { total: 8 * 1024 ** 2, free: 200 * 1024 };
  expect(lowAvailableMemory({ ...system, available: 700 * 1024 }, 'linux')).toBe(false);
  expect(lowAvailableMemory({ ...system, available: 2048 }, 'linux')).toBe(true);
  expect(lowAvailableMemory({ ...system, purgeable: 400 * 1024 }, 'darwin')).toBe(false);
  expect(lowAvailableMemory({ ...system, purgeable: 2048 }, 'darwin')).toBe(true);
  expect(lowAvailableMemory(system, 'win32')).toBe(true);
  expect(lowAvailableMemory({ ...system, total: 128 * 1024 ** 2, free: 2 * 1024 ** 2 }, 'win32')).toBe(false);
});

it('falls back to ordinary idle policies if the OS signal is missing or malformed', () => {
  for (const platform of ['linux', 'darwin', 'other']) {
    expect(lowAvailableMemory({ total: 100, free: 0 }, platform)).toBe(false);
  }
  expect(lowAvailableMemory({ total: 1, free: -1 }, 'win32')).toBe(false);
});
