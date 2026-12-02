import { describe, expect, it } from 'vitest';
import type { AgentAssistantItemSnapshot, AgentRunSnapshot, AgentToolActivitySnapshot } from '@/shared/agent/agent.types';
import { selectAgentLiveStatus } from './agent-live-status';
import { getTranslator } from '@/shared/i18n';

const run: AgentRunSnapshot = {
  id: 'r', sessionId: 's', createdAt: '2026-09-09T00:00:00Z', updatedAt: '2026-09-09T00:00:00Z',
  revision: 1, model: 'test', profileId: 'p', reasoningEffort: 'medium', status: 'running', userPrompt: 'test',
};
const tool: AgentToolActivitySnapshot = {
  id: 't', runId: 'r', sessionId: 's', revision: 1, ordinal: 1, createdAt: run.createdAt,
  status: 'running', permissionBehavior: 'allow', call: { id: 'c', name: 'file.read', input: { path: '/a.txt' } },
};
const message: AgentAssistantItemSnapshot = {
  id: 'm', runId: 'r', sessionId: 's', createdAt: run.createdAt, role: 'assistant', content: '读取后发现新版本。',
  assistantItem: { phase: 'commentary', status: 'streaming', revision: 1, turnOrdinal: 1, updatedAt: run.createdAt },
};

describe('Agent live status', () => {
  it('prefers the structured phase over the historical caption in English', () => {
    const t = getTranslator('en-US');
    expect(selectAgentLiveStatus([{ ...run, livePhase: { kind: 'tool-result' }, currentStep: 'Unrelated caption' }], [], [], t)?.label)
      .toBe('Processing tool result');
    expect(selectAgentLiveStatus([{ ...run, livePhase: { kind: 'reconnecting', attempt: 1, maximum: 3 } }], [], [], t)?.label)
      .toBe('Reconnecting 1/3');
    expect(selectAgentLiveStatus([{ ...run, currentStep: '正在核对结果' }], [], [], t)?.label).toBe('Verifying results');
  });
  it('shows runtime verification and reconnection without leaking candidate text', () => {
    expect(selectAgentLiveStatus([{ ...run, currentStep: '正在核对结果' }], [], [])?.label).toBe('正在核对结果');
    expect(selectAgentLiveStatus([{ ...run, currentStep: '正在重新连接 2/5' }], [], [])?.label).toBe('正在重新连接 2/5');
    expect(selectAgentLiveStatus([{ ...run, currentStep: '正在重新连接 2/5' }], [message], [])).toBeNull();
  });
  it('shows compaction from main state, even before an empty provider turn', () => {
    expect(selectAgentLiveStatus([{ ...run, currentStep: '整理当前任务上下文' }], [message], []))
      .toEqual({ runId: 'r', kind: 'compaction', label: '正在压缩上下文' });
  });
  it('does not duplicate active tools or streaming commentary/final text', () => {
    expect(selectAgentLiveStatus([run], [], [tool])).toBeNull();
    expect(selectAgentLiveStatus([run], [message], [])).toBeNull();
    expect(selectAgentLiveStatus([run], [{ ...message, assistantItem: { ...message.assistantItem, phase: 'final' } }], [])).toBeNull();
    expect(selectAgentLiveStatus([run], [{ ...message, content: '' }], [])?.label).toBe('正在思考');
    expect(selectAgentLiveStatus([{ ...run, status: 'preparing' }], [], [])?.label).toBe('正在思考');
  });
  it.each(['completed', 'failed', 'cancelled', 'interrupted', 'awaiting_approval', 'awaiting_interaction'] as const)(
    'does not animate a %s run', status => {
      expect(selectAgentLiveStatus([{ ...run, status, currentStep: '整理当前任务上下文' }], [], [])).toBeNull();
    },
  );
  it('gives pending user decisions priority and ignores other runs', () => {
    expect(selectAgentLiveStatus([{ ...run, currentStep: '整理当前任务上下文' }], [], [{ ...tool, status: 'awaiting_approval' }])).toBeNull();
    expect(selectAgentLiveStatus([run], [{ ...message, runId: 'other' }], [{ ...tool, runId: 'other' }])?.label).toBe('正在思考');
  });
  it.each(['处理模型响应', '等待确认 file.write', '等待用户输入 interaction.request'])(
    'does not show model thinking during the main-owned handoff %s before tool snapshots arrive', currentStep => {
      expect(selectAgentLiveStatus([{ ...run, currentStep }], [], [])).toBeNull();
    },
  );
  it.each([
    ['准备执行工具', '正在准备工具'], ['准备 computer.observe', '正在准备工具'],
    ['执行 file.read', '正在调用工具'], ['继续执行 shell.run', '正在调用工具'],
    ['准备工具续接', '正在处理工具结果'],
  ])('shows factual handoff feedback for %s until the real tool card arrives', (currentStep, label) => {
    const phase = { ...run, currentStep };
    expect(selectAgentLiveStatus([phase], [], [])?.label).toBe(label);
    expect(selectAgentLiveStatus([phase], [], [tool])).toBeNull();
    expect(selectAgentLiveStatus([phase], [message], [])).toBeNull();
  });
  it('keeps any active tool ahead of compaction and resumes thinking only in the next model phase', () => {
    const completed = { ...tool, status: 'completed' as const, result: { ok: true } };
    const second = { ...tool, id: 't2', ordinal: 2 };
    expect(selectAgentLiveStatus([{ ...run, currentStep: '整理当前任务上下文' }], [], [completed, second])).toBeNull();
    expect(selectAgentLiveStatus([{ ...run, currentStep: '准备工具续接' }], [], [completed])?.label).toBe('正在处理工具结果');
    expect(selectAgentLiveStatus([{ ...run, currentStep: '请求 AI 服务' }], [], [completed])?.label).toBe('正在思考');
    expect(selectAgentLiveStatus([{ ...run, currentStep: '根据工具结果继续思考' }], [], [completed])?.label).toBe('正在思考');
  });
});
