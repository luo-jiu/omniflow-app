import { expect, it } from 'vitest';
import { getTranslator } from '@/shared/i18n';
import type { ActivitySummary } from '@/features/personal-activity';
import { asmrWorkDetails, formatArchiveActivity } from './format-archive-activity';

const zh = getTranslator('zh-CN');
const en = getTranslator('en-US');
const work = { workId: 1, clearVersion: 0, version: 'v' };

it.each(['compact', 'list'] as const)('keeps book and chapter facts separate, including a lone chapter and nested books (%s)', mode => {
  const comic = (row: Partial<ActivitySummary>) => formatArchiveActivity({ ...work, ...row }, 'comic', zh, 'zh-CN', mode);
  const anchor = { kind: 'comic' as const, page: 154, totalPages: 300 };
  expect(comic({}).primary).toBe('');
  expect(comic({ anchor }).secondary).toBe('');
  const chapter = { chapterId: 10, sourceWorkId: 10, sourceWorkName: '第 1 话' };
  expect(comic({ ...chapter, anchor: { ...anchor, index: 1 }, totalItems: 1 }).primary).toBe('第 1 话 · 第 154 页');
  expect(comic({ ...chapter, sourceWorkName: '海边 / 清晨', anchor })).toMatchObject({
    primary: '海边 / 清晨 · 第 154 页', position: '第 154 页', source: '海边 / 清晨',
  });
  expect(comic({ completed: true }).primary).toBe('已完成');
});

it('keeps the chapter page total in the position line of a detailed card', () => {
  const anchor = { kind: 'comic' as const, index: 128, page: 123, totalPages: 143 };
  const row = { ...work, chapterId: 20, anchor };
  expect(formatArchiveActivity(row, 'comic', zh, 'zh-CN')).toMatchObject({
    primary: '第 128 话 · 第 123 / 143 页', secondary: '',
  });
  expect(formatArchiveActivity(row, 'comic', en, 'en-US').primary).toBe('Chapter 128 · Page 123 of 143');
  expect(formatArchiveActivity({ ...row, anchor: { ...anchor, totalPages: 42 } }, 'comic', en, 'en-US').primary)
    .toBe('Chapter 128 · Page 123');
});

it('uses the ordinal within the mixed album, never the episode number or the count of albums', () => {
  const row: ActivitySummary = { ...work, totalItems: 1, anchor: { kind: 'video', index: 8, seconds: 83 } };
  expect(formatArchiveActivity(row, 'image', zh, 'zh-CN').primary).toBe('第 8 项 · 01:23');
  expect(formatArchiveActivity({ ...row, sourceWorkId: 19, sourceWorkName: 'Coast' }, 'image', en, 'en-US').primary)
    .toBe('Coast · Item 8 · 01:23');
  expect(formatArchiveActivity({ ...row, totalItems: 10 }, 'video', zh, 'zh-CN').primary).toBe('第 8 集 · 01:23');
});

it('retains the known duration alongside confirmed track progress, never inventing finished tracks', () => {
  const card = { trackCount: 6, durationSeconds: 3240 };
  const summary = { ...work, completed: true, completedItems: 6, totalItems: 6 };
  expect(asmrWorkDetails(card, zh)).toBe('6 轨 · 54 分钟');
  expect(asmrWorkDetails(card, zh, summary)).toBe('6/6 轨 · 54 分钟');
  expect(asmrWorkDetails(card, zh, { ...summary, completedItems: 1 })).toBe('6 轨 · 54 分钟');
  expect(asmrWorkDetails({ ...card, trackCount: 7 }, zh, summary)).toBe('7 轨 · 54 分钟');
});
