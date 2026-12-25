import { describe, expect, it } from 'vitest';
import { AGENT_COMPLETION_CHECK_MIN_TOOL_CALLS } from '../agent-completion-check';
import { resolveAgentModelAdapter } from '../agent-model-adapter';
import { AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH } from '../agent-provider-model';
import { createAgentRunCapabilitySnapshot } from '../agent-run-capability-snapshot';
import { createAgentToolRegistry } from '../agent-tool-registry';
import { createAgentSkillRegistry } from '../skills/agent-skill-registry';
import { createRunCapabilities } from './run-capabilities';
import { createRunProgress } from './run-progress';

describe('run progress', () => {
  it('reserves bounded call IDs across turns, including fallback ID and suffix collisions', () => {
    const progress = createRunProgress();
    expect(progress.claimId('', 1, 2)).toBe('tool-call-2-3');
    expect(progress.claimId('tool-call-2-3-3-1-1', 1, 3)).toBe('tool-call-2-3-3-1-1');
    expect(progress.claimId('tool-call-2-3', 2, 0)).toBe('tool-call-2-3-3-1-2');
    const id = 'x'.repeat(AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH + 1);
    const initial = progress.claimId(id, 3, 0);
    const duplicate = progress.claimId(id, 4, 0);
    expect(duplicate).toHaveLength(AGENT_PROVIDER_TOOL_CALL_ID_MAX_LENGTH);
    expect(duplicate).not.toBe(initial);
    expect(createRunProgress().claimId(id, 3, 0)).toBe(initial);
  });

  it('resumes at most two interrupted reads and blocks recovery after a non-read attempt', () => {
    const error = new TypeError('fetch failed');
    const reader = createRunProgress();
    const writer = createRunProgress();
    expect(reader.resumeInterruptedRead(error, true, true)).toBe(0);
    expect(reader.resumeInterruptedRead(error, false, false)).toBe(0);
    expect(reader.resumeInterruptedRead(error, false, true)).toBe(1);
    writer.attemptedNonRead();
    expect(writer.resumeInterruptedRead(error, false, true)).toBe(0);
    expect(reader.resumeInterruptedRead(error, false, true)).toBe(2);
    expect(reader.resumeInterruptedRead(error, false, true)).toBe(0);
  });

  it('checks a completed read batch only once, with no pending tools or write attempts', () => {
    const reader = createRunProgress();
    const writer = createRunProgress();
    writer.attemptedNonRead();
    for (let index = 0; index < AGENT_COMPLETION_CHECK_MIN_TOOL_CALLS; index++) {
      expect(reader.shouldCheck(0)).toBe(false);
      reader.completedTool();
      writer.completedTool();
    }
    expect(writer.shouldCheck(0)).toBe(false);
    expect(reader.shouldCheck(1)).toBe(false);
    expect(reader.shouldCheck(0)).toBe(true);
    reader.beginReview();
    expect(reader.reviewPending).toBe(true);
    reader.finishReview();
    expect(reader.reviewPending).toBe(false);
    expect(reader.shouldCheck(0)).toBe(false);
  });

  it('detects repeating multi-turn cycles across volatile shell metadata, preserving meaningful changes', () => {
    const progress = createRunProgress();
    const record = (index: number, output: number) => progress.assertToolTurnMadeProgress([{
      name: 'shell.run',
      input: { command: 'fixture' },
      result: { ok: true, data: { durationMs: index, executionId: String(index), logRef: String(index), output } },
    }]);
    for (let index = 0; index < 27; index++) record(index, index);
    for (let index = 0; index < 23; index++) record(index, index % 8);
    expect(() => record(23, 7)).toThrow(/无进展/);
  });
});

function createCapabilities() {
  return createRunCapabilities(
    { appContext: { libraryId: 7, platform: 'unknown', selectedNodeIds: [] } },
    createAgentRunCapabilitySnapshot({
      toolSnapshot: createAgentToolRegistry().createSnapshot(),
      skillSnapshot: createAgentSkillRegistry().createRunSnapshot(),
    }),
    resolveAgentModelAdapter({ providerType: 'openai' }, 'fixture'),
  );
}

describe('run capability state', () => {
  it('keeps the latest 500 in-library nodes and replaces matching IDs without sharing state', () => {
    const first = createCapabilities();
    const second = createCapabilities();
    const nodes = Array.from({ length: 501 }, (_, index) => ({
      id: index + 1, libraryId: 7, name: 'node', type: 'file' as const, parentId: 0,
    }));
    first.receivePerception({ collectedAt: '', selectedNodes: [], knownNodes: nodes });
    first.receivePerception({ collectedAt: '', selectedNodes: [], knownNodes: [
      { ...nodes[1], name: 'updated' }, { ...nodes[2], libraryId: 8, name: 'other' },
    ] });
    first.receivePerception(undefined);
    expect(first.perception?.knownNodes).toHaveLength(500);
    expect(first.perception?.knownNodes?.[0]).toMatchObject({ id: 2, name: 'updated' });
    expect(first.perception?.knownNodes?.[1]).toMatchObject({ id: 3, libraryId: 7, name: 'node' });
    expect(second.perception).toBeUndefined();
  });

  it('keeps activation preflight, confirmation and delivery distinct for each run', () => {
    const first = createCapabilities();
    const second = createCapabilities();
    const result = { ok: true, data: { skillId: 'fixture', version: '1', instructions: 'body' } };
    expect(() => first.acceptActivation({ ok: false }, result)).toThrow(/预检/);
    expect(first.activeSkillId).toBeUndefined();
    first.acceptActivation(result, result);
    expect(first.activeSkillId).toBe('fixture');
    expect(first.activationContext(result)).toBe(result);
    first.markSkillLoaded(result);
    expect(first.activationContext(result).data).toMatchObject({ skillId: 'fixture', alreadyLoaded: true });
    expect(first.activationContext(result).data).not.toHaveProperty('instructions');
    expect(second.activeSkillId).toBeUndefined();
    expect(second.activationContext(result)).toBe(result);
  });
});
