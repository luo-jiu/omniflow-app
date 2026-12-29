import type { AgentTool } from '../agent-tool-registry';
import {
  AGENT_LIBRARY_BATCH_LIMITS,
  AGENT_LIBRARY_BATCH_OPERATIONS,
  hasAgentLibraryBatchScope,
  isAgentLibraryBatchAction,
} from '../../../../src/shared/agent/agent-library-batch';
import { AGENT_BUILT_IN_TYPES, normalizeAgentNodeConfigureInput } from '../../../../src/shared/agent/agent-node-config';

export const libraryBatchTool: AgentTool = {
  name: 'library.batch', executor: 'renderer', risk: 'write', timeoutMs: 120_000,
  description: `批量整理资料库文件。每项独立执行并继续后续项；commit_unknown 必须先核对，不能盲目重试。支持 ${AGENT_LIBRARY_BATCH_OPERATIONS.join('、')}。tag.update 只增删当前库已有文件标签，须提供 nodeId 和不重叠的 addTagIds 或 removeTagIds。`,
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['actions'],
    properties: {
      libraryId: { type: 'integer', minimum: 1 },
      actions: {
        type: 'array', ...AGENT_LIBRARY_BATCH_LIMITS,
        items: {
          type: 'object', additionalProperties: false, required: ['operation'],
          properties: {
            operation: { type: 'string', enum: [...AGENT_LIBRARY_BATCH_OPERATIONS] },
            builtInType: { type: 'string', enum: [...AGENT_BUILT_IN_TYPES] }, archiveMode: { type: 'integer', enum: [0, 1] },
            path: { type: 'string' }, nodeId: { type: 'integer', minimum: 1 },
            parentPath: { type: 'string' }, parentId: { type: 'integer', minimum: 1 }, name: { type: 'string' },
            addTagIds: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'integer', minimum: 1 } },
            removeTagIds: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'integer', minimum: 1 } },
            conflictPolicy: { type: 'string', enum: ['error', 'auto_rename'] },
          },
          if: { properties: { operation: { const: 'tag.update' } }, required: ['operation'] },
          then: {
            properties: {
              nodeId: { type: 'integer', maximum: Number.MAX_SAFE_INTEGER },
              path: false, name: false, parentPath: false, parentId: false, conflictPolicy: false, builtInType: false, archiveMode: false,
            },
            required: ['nodeId'],
            anyOf: [
              { properties: { addTagIds: { type: 'array', minItems: 1 } }, required: ['addTagIds'] },
              { properties: { removeTagIds: { type: 'array', minItems: 1 } }, required: ['removeTagIds'] },
            ],
          },
          else: { properties: { addTagIds: false, removeTagIds: false } },
        },
      },
    },
  },
  validate(input, context) {
    if (!hasAgentLibraryBatchScope(input, context.appContext.libraryId)) return { ok: false, message: '批量操作参数无效' };
    for (const item of input.actions) {
      if (!isAgentLibraryBatchAction(item)) return { ok: false, message: '批量操作参数无效' };
      const { operation, ...config } = item;
      if (operation !== 'node.configure') continue;
      try { normalizeAgentNodeConfigureInput(config); }
      catch (error) { return { ok: false, message: error instanceof Error ? error.message : '目录配置参数无效' }; }
    }
    return { ok: true };
  },
  assess() { return { behavior: 'ask', risk: 'write', preview: { title: '批量整理资料库', description: '逐项执行并保留部分成功结果', risk: 'write' } }; },
  createRendererRequest(input, context) { return { ...(input as object), libraryId: Number(context.appContext.libraryId) }; },
};
