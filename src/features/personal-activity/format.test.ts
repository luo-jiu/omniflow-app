import { expect, it } from 'vitest';
import { getTranslator } from '@/shared/i18n';
import { formatActivity, formatActivityAnchor, formatMediaProgress } from './format';
import type { ActivitySummary } from './types';

const zh = getTranslator('zh-CN');
const en = getTranslator('en-US');
const work = { workId: 10, clearVersion: 2, version: 'dir' };
const audio = (row: Partial<ActivitySummary>) => formatActivity({ ...work, ...row }, 'audio', zh, 'zh-CN');

it('keeps unknown activity blank and distinguishes listening from completed tracks and a replay', () => {
  expect(audio({})).toEqual({ primary: '', secondary: '', status: 'none' });
  expect(audio({ trialSeconds: 12, touched: 1 })).toMatchObject({ primary: '听过', status: 'used' });
  expect(audio({ touched: 1, totalItems: 8, plays: 1 })).toMatchObject({ primary: '听过 1/8 轨', secondary: '' });
  expect(audio({ completed: true, totalItems: 1, plays: 6 })).toMatchObject({ primary: '已听完', secondary: '播放 6 次' });
  const anchor = { kind: 'audio', seconds: 756, index: 3 } as const;
  expect(audio({ completed: true, anchor, touched: 3, totalItems: 8 })).toEqual({
    primary: '第 3 轨 · 12:36', secondary: '听过 3/8 轨', status: 'resume',
  });
  expect(audio({ anchor, totalItems: 1 }).primary).toBe('12:36');
});

it('keeps zero, hours, chapters, exact source titles and reading locations distinct', () => {
  expect(formatActivityAnchor({ kind: 'video', seconds: 0, endSeconds: 3601, index: 4 }, en)).toBe('Episode 4 · 00:00–1:00:01');
  expect(formatActivityAnchor({ kind: 'comic', index: 4, page: 7 }, zh)).toBe('第 4 话 · 第 7 页');
  expect(formatActivityAnchor({ kind: 'image' }, zh)).toBe('已查看');
  expect(formatActivityAnchor({ kind: 'text', line: 128 }, en)).toBe('Line 128');
  expect(formatActivityAnchor({ kind: 'text', label: '海岸步道', line: 128 }, en)).toBe('海岸步道');
  expect(formatActivityAnchor({ kind: 'pdf', page: 46, totalPages: 128 }, zh)).toBe('第 46 / 128 页');
  expect(formatActivityAnchor({ kind: 'sheet', label: '预算表', cell: 'B12' }, en)).toBe('预算表 · B12');
});

it('never interprets per-track plays as full repeats of a collection or a manually completed work', () => {
  const multi = { ...work, completed: true, touched: 2, totalItems: 2, completedItems: 2, plays: 2 };
  expect(audio(multi)).toEqual({ primary: '已听完', secondary: '2/2 轨', status: 'completed' });
  expect(formatActivity(multi, 'video', zh, 'zh-CN').secondary).toBe('2/2 集');
  expect(formatActivity(multi, 'audio', en, 'en-US').secondary).toBe('2/2 tracks');
  expect(formatActivity(multi, 'video', en, 'en-US').secondary).toBe('2/2 episodes');
  for (const completedItems of [0, 1, undefined]) {
    expect(audio({ ...multi, completedItems }).secondary).toBe('');
  }
  expect(audio({ completed: true, plays: 4 }).secondary).toBe('');
  expect(audio({ ...multi, anchor: { kind: 'audio', seconds: 41, index: 2 } })).toMatchObject({
    primary: '第 2 轨 · 00:41', status: 'resume',
  });
});

it('keeps a short state only in dedicated media lists and gives a new location precedence', () => {
  const short = (row: Partial<ActivitySummary>) => formatMediaProgress({ ...work, ...row }, 'audio', zh, 'zh-CN');
  expect(short({})).toEqual({ primary: '', secondary: '', status: 'none' });
  expect(short({ trialSeconds: 12 }).primary).toBe('听过');
  expect(short({ touched: 2, totalItems: 5 }).primary).toBe('听过');
  expect(short({ completed: true, plays: 3, totalItems: 1 })).toEqual({ primary: '已听完', status: 'completed', secondary: '' });
  expect(short({ completed: true, anchor: { kind: 'audio', seconds: 97 } }).primary).toBe('01:37');
  expect(formatMediaProgress({ ...work, trialSeconds: 12 }, 'video', zh, 'zh-CN').primary).toBe('看过');
  expect(formatMediaProgress({ ...work, trialSeconds: 12 }, 'video', en, 'en-US').primary).toBe('Watched');
  expect(formatMediaProgress({ ...work, trialSeconds: 12 }, 'audio', en, 'en-US').primary).toBe('Listened');
  expect(formatMediaProgress({ ...work, anchor: { kind: 'image' } }, 'image', zh, 'zh-CN').primary).toBe('已查看');
});

it.each(['audio', 'video'] as const)('shows the real %s stop point after a seek and short playback', kind => {
  const row = { ...work, trialSeconds: 7, anchor: { kind, seconds: 105.125, index: 4 } };
  for (const format of [formatActivity, formatMediaProgress]) {
    expect(format(row, kind, zh, 'zh-CN')).toMatchObject({
      primary: kind === 'audio' ? '第 4 轨 · 01:45' : '第 4 集 · 01:45', status: 'resume',
    });
    expect(format(row, kind, en, 'en-US').primary).toBe(kind === 'audio' ? 'Track 4 · 01:45' : 'Episode 4 · 01:45');
    expect(format({ ...row, anchor: undefined, completed: true }, kind, en, 'en-US').status).toBe('completed');
  }
});
