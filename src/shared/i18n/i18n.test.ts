import { afterEach, expect, it, vi } from 'vitest';
import { getDateTimeFormatter, getNumberFormatter, getTranslator, type MessageKey } from './index';

afterEach(() => vi.restoreAllMocks());

it('formats plurals and interpolates user content as plain text', () => {
  const en = getTranslator('en-US');
  const zh = getTranslator('zh-CN');
  expect([0, 1, 2, 1234].map(count => en('recent.itemCount', { count }))).toEqual(['0 items', '1 item', '2 items', '1,234 items']);
  expect(zh('recent.itemCount', { count: 2 })).toBe('2 项');
  expect(en('recent.open', { name: '<漫画>{name}.jpg' })).toBe('Open <漫画>{name}.jpg');
});

it('uses locale and formatter options as the cache key', () => {
  const a = getDateTimeFormatter('zh-CN', { timeZone: 'Asia/Shanghai', hour: 'numeric' });
  expect(a).toBe(getDateTimeFormatter('zh-CN', { hour: 'numeric', timeZone: 'Asia/Shanghai' }));
  expect(a).not.toBe(getDateTimeFormatter('en-US', { hour: 'numeric', timeZone: 'Asia/Shanghai' }));
  expect(a).not.toBe(getDateTimeFormatter('zh-CN', { hour: 'numeric', timeZone: 'UTC' }));
  expect(getNumberFormatter('en-US', { style: 'percent' }).format(0.25)).toBe('25%');
});

it('reports unavailable keys without exposing interpolated values', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const t = getTranslator('en-US');
  expect(t('invalid.notRegistered' as MessageKey, { name: 'private' })).toBe('This information is unavailable');
  expect(log.mock.calls.flat().join(' ')).toContain('invalid.notRegistered');
  expect(log.mock.calls.flat().join(' ')).not.toContain('private');
});
