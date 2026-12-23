import { expect, it } from 'vitest';
import { createFileResultDateFormatter } from './file-result-dates';

const timestamp = (value: string) => Date.parse(value);

it('uses the same local calendar day in both locales, including a day shorter than 24 hours', () => {
  const now = timestamp('2025-03-10T07:30:00Z');
  const zone = 'America/Los_Angeles';
  const en = createFileResultDateFormatter('en-US', now, zone);
  const zh = createFileResultDateFormatter('zh-CN', now, zone);
  expect(en(timestamp('2025-03-10T07:20:00Z')).label).toBe('Today, 12:20 AM');
  expect(zh(timestamp('2025-03-10T07:20:00Z')).label).toBe('今天 00:20');
  expect(en(timestamp('2025-03-09T08:30:00Z')).label).toBe('Yesterday, 12:30 AM');
  expect(zh(timestamp('2025-03-09T08:30:00Z')).label).toBe('昨天 00:30');
});

it('preserves the date across a year boundary and displays older dates in the chosen locale', () => {
  const now = timestamp('2026-01-01T16:30:00Z');
  const zone = 'Asia/Shanghai';
  const en = createFileResultDateFormatter('en-US', now, zone);
  const zh = createFileResultDateFormatter('zh-CN', now, zone);
  expect(en(timestamp('2026-01-01T15:15:00Z')).label).toBe('Yesterday, 11:15 PM');
  expect(zh(timestamp('2026-01-01T15:15:00Z')).label).toBe('昨天 23:15');
  expect(en(timestamp('2025-12-31T01:00:00Z'))).toEqual({ label: '12/31/25', title: 'Dec 31, 2025, 9:00 AM' });
  expect(zh(timestamp('2025-12-31T01:00:00Z'))).toEqual({ label: '2025/12/31', title: '2025年12月31日 09:00' });
});
