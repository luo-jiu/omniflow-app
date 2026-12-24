import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { SubtitleTranslationConfig, SubtitleTranslationRow } from './types';

const {
  beginSubtitleTranslationRun,
  endSubtitleTranslationRun,
  translateSubtitleRow,
} = vi.hoisted(() => ({
  beginSubtitleTranslationRun: vi.fn(),
  endSubtitleTranslationRun: vi.fn(),
  translateSubtitleRow: vi.fn(),
}));

vi.mock('./subtitle-translation.service', () => ({
  beginSubtitleTranslationRun,
  endSubtitleTranslationRun,
  translateSubtitleRow,
}));

import { subtitleTranslationRunner } from './subtitle-translation.runner';

const CONFIG: SubtitleTranslationConfig = {
  contextWindow: 5,
  model: 'test-model',
  presetPrompt: '',
  reasoningEffort: 'auto',
};

function createRow(id: string, translatedText: string): SubtitleTranslationRow {
  return {
    endMs: 1000,
    endTimestamp: '00:00:01,000',
    id,
    index: Number(id),
    sourceText: `source-${id}`,
    startMs: 0,
    startTimestamp: '00:00:00,000',
    status: translatedText ? 'success' : 'idle',
    translatedText,
  };
}

describe('subtitleTranslationRunner', () => {
  beforeEach(() => {
    subtitleTranslationRunner.stop();
    subtitleTranslationRunner.drainResults(3);
    subtitleTranslationRunner.drainResults(4);
    beginSubtitleTranslationRun.mockReset();
    beginSubtitleTranslationRun.mockResolvedValue('run-session-id');
    endSubtitleTranslationRun.mockReset();
    endSubtitleTranslationRun.mockResolvedValue(true);
    translateSubtitleRow.mockReset();
    translateSubtitleRow.mockImplementation(async (_config, rows, rowIndex) => (
      `translated-${rows[rowIndex].id}`
    ));
  });

  it('默认只处理尚未翻译的字幕', async () => {
    subtitleTranslationRunner.start(
      CONFIG,
      [createRow('1', 'existing'), createRow('2', '')],
      3,
      'profile-id',
    );

    expect(subtitleTranslationRunner.getSnapshot().totalCount).toBe(1);
    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));
    expect(translateSubtitleRow).toHaveBeenCalledTimes(1);
    expect(translateSubtitleRow.mock.calls[0][2]).toBe(1);
    expect(translateSubtitleRow.mock.calls[0][4]).toBe('run-session-id');
    expect(endSubtitleTranslationRun).toHaveBeenCalledWith('run-session-id');
  });

  it('全文重译会处理已有译文和空译文', async () => {
    subtitleTranslationRunner.start(
      CONFIG,
      [createRow('1', 'existing'), createRow('2', '')],
      3,
      'profile-id',
      'all',
    );

    expect(subtitleTranslationRunner.getSnapshot().totalCount).toBe(2);
    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));
    expect(translateSubtitleRow).toHaveBeenCalledTimes(2);
    expect(translateSubtitleRow.mock.calls.map((call) => call[2])).toEqual([0, 1]);
    expect(Array.from(subtitleTranslationRunner.drainResults(3).keys())).toEqual(['1', '2']);
  });

  it.each([
    ['all', [0, 1, 2, 0, 4]],
    ['untranslated', [1, 0, 4]],
  ] as const)('%s 按原顺序请求，重复 ID 始终命中首行，后续请求可见此前译文', async (scope, indices) => {
    const input = [
      createRow('1', 'existing'), createRow('2', ''), createRow('3', 'keep'),
      { ...createRow('1', ''), sourceText: 'duplicate' }, createRow('4', '  '),
    ];
    const context: string[][] = [];
    translateSubtitleRow.mockImplementation(async (_config, rows: SubtitleTranslationRow[]) => {
      context.push(rows.map((row) => row.translatedText));
      return `result-${context.length}`;
    });

    subtitleTranslationRunner.start(CONFIG, input, 3, 'profile-id', scope);
    input.reverse();
    input[0].id = 'changed';
    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));

    expect(translateSubtitleRow.mock.calls.map((call) => call[2])).toEqual(indices);
    const expected = ['existing', '', 'keep', '', '  '];
    indices.forEach((index, n) => {
      expect(context[n]).toEqual(expected);
      expected[index] = `result-${n + 1}`;
    });
    expect(subtitleTranslationRunner.getSnapshot().doneCount).toBe(indices.length);
    const results = subtitleTranslationRunner.drainResults(3);
    expect(results.get('1')?.translatedText).toBe(expected[0]);
    expect(results.get('4')?.translatedText).toBe(expected[4]);
  });

  it('没有待译行时不启动会话', () => {
    subtitleTranslationRunner.start(CONFIG, [], 3, 'profile-id', 'all');
    subtitleTranslationRunner.start(CONFIG, [createRow('1', 'existing')], 3, 'profile-id');
    expect(beginSubtitleTranslationRun).not.toHaveBeenCalled();
    expect(translateSubtitleRow).not.toHaveBeenCalled();
  });

  it('会话启动失败只标记待译行', async () => {
    beginSubtitleTranslationRun.mockRejectedValueOnce(new Error('start failed'));
    subtitleTranslationRunner.start(CONFIG, [
      createRow('1', ''), createRow('2', 'existing'), createRow('3', ''),
    ], 3, 'profile-id');

    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));
    expect(subtitleTranslationRunner.getSnapshot().doneCount).toBe(2);
    const failure = { status: 'error', error: 'start failed', translatedText: '' };
    expect([...subtitleTranslationRunner.drainResults(3)]).toEqual([['1', failure], ['3', failure]]);
    expect(translateSubtitleRow).not.toHaveBeenCalled();
    expect(endSubtitleTranslationRun).not.toHaveBeenCalled();
  });

  it('单行失败后继续请求下一行', async () => {
    translateSubtitleRow.mockRejectedValueOnce(new Error('row failed'));
    subtitleTranslationRunner.start(CONFIG, [createRow('1', ''), createRow('2', '')], 3, 'profile-id');

    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));
    expect(subtitleTranslationRunner.getSnapshot().doneCount).toBe(2);
    expect([...subtitleTranslationRunner.drainResults(3)]).toEqual([
      ['1', { status: 'error', error: 'row failed', translatedText: '' }],
      ['2', { status: 'success', error: '', translatedText: 'translated-2' }],
    ]);
  });

  it('按资料库隔离任务状态和待消费结果', async () => {
    subtitleTranslationRunner.start(CONFIG, [createRow('1', '')], 3, 'profile-id');

    expect(subtitleTranslationRunner.getSnapshot(4)).toMatchObject({
      libraryId: 4,
      running: false,
    });
    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot(3).running).toBe(false));

    expect(subtitleTranslationRunner.drainResults(4).size).toBe(0);
    expect(subtitleTranslationRunner.drainResults(3).get('1')?.translatedText)
      .toBe('translated-1');
  });

  it('订阅方逐次消费结果时不会丢失后续字幕', async () => {
    const received = new Map<string, unknown>();
    const unsubscribe = subtitleTranslationRunner.subscribe(() => {
      subtitleTranslationRunner.drainResults(3).forEach((result, rowId) => {
        received.set(rowId, result);
      });
    });

    try {
      subtitleTranslationRunner.start(
        CONFIG,
        [createRow('1', ''), createRow('2', '')],
        3,
        'profile-id',
      );
      await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot(3).running).toBe(false));
      expect(Array.from(received.keys())).toEqual(['1', '2']);
    } finally {
      unsubscribe();
    }
  });

  it.each([3, 4])('停止后在资料库 %i 重启，旧会话立即释放且迟到结果不写回', async (libraryId) => {
    let resolveTranslation!: (value: string) => void;
    translateSubtitleRow.mockImplementationOnce(() => new Promise<string>((resolve) => {
      resolveTranslation = resolve;
    }));

    subtitleTranslationRunner.start(CONFIG, [createRow('1', ''), createRow('2', '')], 3, 'profile-id');
    await vi.waitFor(() => expect(translateSubtitleRow).toHaveBeenCalledTimes(1));

    subtitleTranslationRunner.stop(4);
    expect(subtitleTranslationRunner.getSnapshot(3).running).toBe(true);
    expect(endSubtitleTranslationRun).not.toHaveBeenCalled();

    if (libraryId === 3) {
      subtitleTranslationRunner.stop(3);
      expect(endSubtitleTranslationRun).toHaveBeenCalledWith('run-session-id');
    }
    beginSubtitleTranslationRun.mockResolvedValueOnce('new-session');
    subtitleTranslationRunner.start(CONFIG, [
      createRow('2', 'existing'), createRow('1', ''),
    ], libraryId, 'new-profile');
    expect(endSubtitleTranslationRun).toHaveBeenCalledWith('run-session-id');
    await vi.waitFor(() => expect(subtitleTranslationRunner.getSnapshot().running).toBe(false));
    resolveTranslation('late');
    await vi.waitFor(() => expect(endSubtitleTranslationRun).toHaveBeenCalledTimes(3));

    expect(translateSubtitleRow.mock.calls.map((call) => call.slice(2))).toEqual([
      [0, 'profile-id', 'run-session-id'], [1, 'new-profile', 'new-session'],
    ]);
    expect(subtitleTranslationRunner.getSnapshot()).toMatchObject({ libraryId, doneCount: 1 });
    expect(subtitleTranslationRunner.drainResults(libraryId).get('1')?.translatedText).toBe('translated-1');
    if (libraryId === 4) {
      expect(subtitleTranslationRunner.drainResults(3).get('1')?.status).toBe('idle');
    }
  });
});
