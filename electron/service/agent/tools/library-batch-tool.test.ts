import { describe, expect, it } from 'vitest';
import {
  AGENT_LIBRARY_BATCH_LIMITS,
  AGENT_LIBRARY_BATCH_OPERATIONS,
  type AgentLibraryBatchOperation,
} from '../../../../src/shared/agent/agent-library-batch';
import { createAgentToolRegistry } from '../agent-tool-registry';
import { libraryBatchTool } from './library-batch-tool';

const context = {
  appContext: { libraryId: 3, platform: 'darwin' as const, selectedNodeIds: [] },
  signal: new AbortController().signal,
  onProgress: () => undefined,
};
const registry = createAgentToolRegistry([libraryBatchTool]);
const examples = {
  'file.rename': { nodeId: 11, name: 'new.txt' },
  'file.move': { nodeId: 11, parentId: 12 },
  'file.copy': { path: '/docs/a.txt', parentPath: '/docs/sub' },
  'tag.update': { nodeId: 11, addTagIds: [1] },
  'node.configure': { nodeId: 12, builtInType: 'AUDIO', archiveMode: 1 },
} satisfies Record<AgentLibraryBatchOperation, object>;

describe('library.batch provider and main contract', () => {
  it.each(AGENT_LIBRARY_BATCH_OPERATIONS)('publishes and accepts %s', async operation => {
    const input = { actions: [{ operation, ...examples[operation] }] };
    expect(libraryBatchTool.description).toContain(operation);
    expect(registry.validateInput('library.batch', input).ok).toBe(true);
    expect(await libraryBatchTool.validate?.(input, context)).toEqual({ ok: true });
    expect(libraryBatchTool.createRendererRequest?.(input, context)).toEqual({ libraryId: 3, ...input });
  });

  it('keeps the provider and main bounds aligned with the execution contract', async () => {
    const { minItems, maxItems } = AGENT_LIBRARY_BATCH_LIMITS;
    expect(libraryBatchTool.inputSchema).toMatchObject({
      properties: { actions: { minItems, maxItems, items: { properties: { operation: { enum: AGENT_LIBRARY_BATCH_OPERATIONS } } } } },
    });
    for (const count of [minItems - 1, minItems, maxItems, maxItems + 1]) {
      const input = { actions: Array.from({ length: count }, () => ({ operation: 'file.move', ...examples['file.move'] })) };
      const accepted = count >= minItems && count <= maxItems;
      expect(registry.validateInput('library.batch', input).ok).toBe(accepted);
      expect((await libraryBatchTool.validate?.(input, context))?.ok).toBe(accepted);
    }
  });

  it.each([
    { operation: 'library.batch' },
    { operation: 'tag.update', nodeId: 11, usage: 'content', addTagIds: [8] },
    { operation: 'tag.update', nodeId: 11, dimension: 'creator', addTagIds: [8] },
    { operation: 'tag.update', nodeId: 11, addTagIds: [8, 8] },
    { operation: 'file.rename', nodeId: 11, name: 'a', addTagIds: [8] },
    { operation: 'file.delete', nodeId: 11 },
    { operation: 'plugin.rename', nodeId: 11 },
    { operation: 'tag.update', path: '/docs/a.txt', addTagIds: [1] },
    { operation: 'tag.update', path: '/docs/a.txt', nodeId: 21, addTagIds: [1] },
    { operation: 'tag.update', nodeId: Number.MAX_SAFE_INTEGER + 1, addTagIds: [1] },
  ])('rejects unsupported operations and ambiguous tag targets in both validators: %o', async action => {
    const input = { actions: [action] };
    expect(registry.validateInput('library.batch', input).ok).toBe(false);
    expect((await libraryBatchTool.validate?.(input, context))?.ok).toBe(false);
  });

  it('rejects a foreign library and invalid directory configurations before dispatch', async () => {
    const actions = [{ operation: 'node.configure', nodeId: 12, builtInType: 'DEF' }];
    expect((await libraryBatchTool.validate?.({ libraryId: 4, actions }, context))?.ok).toBe(false);
    expect((await libraryBatchTool.validate?.({ actions: [{ ...actions[0], archiveMode: 1 }] }, context))?.ok).toBe(false);
  });
});
