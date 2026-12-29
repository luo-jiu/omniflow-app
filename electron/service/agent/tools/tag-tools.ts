import { validFileLabelDelta } from '../../../../src/shared/agent/agent-file-labels';
import type { AgentTool, AgentToolExecutionContext } from '../agent-tool-registry';

function target(input: unknown, context: AgentToolExecutionContext) {
  const query = input as { nodeId?: number };
  if (query.nodeId === undefined) return undefined;
  const node = context.perception?.knownNodes?.find(item => item.id === query.nodeId
    && item.libraryId === context.appContext.libraryId);
  if (!node) throw new Error('请先使用 file.stat/file.resolve 确认当前资料库节点');
  return node;
}

const tagListTool: AgentTool = {
  name: 'tag.list', executor: 'renderer', risk: 'read', timeoutMs: 30000,
  description: '按名称查询当前资料库已启用的文件标签，或已确认 nodeId 的直接文件标签（包含停用项）。每页最多10项，续页原样传 nextCursor，保持 nodeId/keyword 不变。',
  inputSchema: { type: 'object', additionalProperties: false, properties: {
    nodeId: { type: 'integer', minimum: 1 }, keyword: { type: 'string', maxLength: 64 },
    cursor: { type: 'string', minLength: 1, maxLength: 256 },
    limit: { type: 'integer', minimum: 1, maximum: 10 },
  } },
  validate(input, context) {
    try {
      if (Object.keys(input as object).some(key => !['nodeId', 'keyword', 'cursor', 'limit'].includes(key))) {
        return { ok: false, message: '仅支持查询文件标签，请重新选择筛选条件' };
      }
      target(input, context);
      return { ok: true };
    }
    catch (error) { return { ok: false, message: error instanceof Error ? error.message : '标签目标无效' }; }
  },
  assess: () => ({ behavior: 'allow', risk: 'read' }),
  createRendererRequest(input, context) {
    const node = target(input, context);
    return { ...(input as object), libraryId: context.appContext.libraryId,
      ...(node ? { target: { id: node.id, libraryId: node.libraryId, parentId: node.parentId,
        name: node.name, ext: node.ext || '', type: node.type, path: node.path, updatedAt: node.updatedAt } } : {}) };
  },
};

const tagUpdateTool: AgentTool = {
  name: 'tag.update', executor: 'renderer', risk: 'write', timeoutMs: 60000,
  description: '给当前资料库明确节点原子增加或移除已有文件标签，不覆盖其他标签或文件内容。先 file.stat/file.resolve 确认 nodeId，tag.list 查询标签 ID；不是创建、修改或删除标签定义。addTagIds/removeTagIds 各最多100项、不可重叠，至少一项非空。',
  inputSchema: { type: 'object', additionalProperties: false, required: ['nodeId'], properties: {
    nodeId: { type: 'integer', minimum: 1 },
    addTagIds: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'integer', minimum: 1 } },
    removeTagIds: { type: 'array', maxItems: 100, uniqueItems: true, items: { type: 'integer', minimum: 1 } },
  } },
  validate(input, context) {
    try {
      if (!target(input, context)) throw new Error('需要明确 nodeId');
      const query = input as { addTagIds?: number[]; removeTagIds?: number[] };
      if (Object.keys(query).some(key => !['nodeId', 'addTagIds', 'removeTagIds'].includes(key)) || !validFileLabelDelta(query)) {
        throw new Error('仅能增删明确的文件标签 ID，不可重复或重叠');
      }
      return { ok: true };
    } catch (error) { return { ok: false, message: error instanceof Error ? error.message : '标签修改参数无效' }; }
  },
  assess(input, context) {
    const node = target(input, context)!;
    const query = input as { addTagIds?: number[]; removeTagIds?: number[] };
    return { behavior: 'ask', risk: 'write', preview: { title: '更新节点标签', risk: 'write',
      description: `更新“${node.path || node.name}”的指定标签，保留其他标签。`,
      details: [{ label: '增加标签 ID', value: (query.addTagIds || []).join(', ') || '无' },
        { label: '移除标签 ID', value: (query.removeTagIds || []).join(', ') || '无' }] } };
  },
  createRendererRequest: tagListTool.createRendererRequest,
};

export function getAgentTagTools(): AgentTool[] { return [tagListTool, tagUpdateTool]; }
