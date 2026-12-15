import { AgentDocumentIssue } from '../../../../src/shared/agent/agent-document-issue';
import type { AgentTool, AgentToolExecutionContext } from '../agent-tool-registry';
import { runAgentDocument } from '../documents/document-runner';
import { AGENT_DOCUMENT_FORMATS, type AgentDocumentFormat, type AgentDocumentJob } from '../documents/document.types';
import { sheetQueryProperties, sheetReadProperties } from './sheet-query-schema';
import { AGENT_READ_DEFAULT_OUTPUT_TOKENS } from '../agent-text-reader';
import { packAgentTextResult } from '../agent-text-result';
import crypto from 'node:crypto';

type Input = Pick<AgentDocumentJob, 'page' | 'sheet' | 'range' | 'filters' | 'aggregate'> & {
  nodeId?: number; path?: string; format?: AgentDocumentFormat;
  offset?: number; column?: number; limit?: number; revision?: string;
};
async function formatOf(value: Input, context: AgentToolExecutionContext): Promise<AgentDocumentFormat> {
  let f = value.format;
  if (!f && context.readLibraryMetadata) {
    const node = (await context.readLibraryMetadata({ kind: 'stat', nodeId: value.nodeId }, context.signal)).node;
    f = String(node?.ext || node?.mimeType || '').replace(/^\./u, '').split('/').at(-1) as AgentDocumentFormat;
  }
  if (!f || !AGENT_DOCUMENT_FORMATS.some(format => format === f?.toLowerCase())) throw new AgentDocumentIssue('agent.document.formatMissing');
  return f.toLowerCase() as AgentDocumentFormat;
}
async function run(value: unknown, context: AgentToolExecutionContext, operation: 'inspect'|'read'|'render'|'query') {
  const query = value as Input;
  if ((query.nodeId === undefined) === (query.path === undefined)) throw new AgentDocumentIssue('agent.document.invalidTarget');
  let nodeId = query.nodeId;
  if (nodeId === undefined && query.path && context.readLibraryMetadata) {
    nodeId = (await context.readLibraryMetadata({ kind: 'resolve', path: query.path, nodeType: 'file' }, context.signal)).node?.id;
  }
  if (!Number.isSafeInteger(nodeId) || Number(nodeId) < 1) throw new AgentDocumentIssue('agent.document.targetMissing');
  const resolvedNodeId = Number(nodeId);
  const format = await formatOf({ ...query, nodeId: resolvedNodeId }, context);
  if (!context.readLibraryDocument) throw new AgentDocumentIssue('agent.document.unavailable');
  if (operation === 'render') {
    if (format !== 'pdf' && format !== 'pptx') throw new AgentDocumentIssue('agent.document.viewFormat');
    if (!context.readLibraryDocumentImage) throw new AgentDocumentIssue('agent.document.imageUnavailable');
    // 图片通道已经负责权限复验、下载、渲染和会话绑定。不要在这里另读一次源文件。
    return { ok: true, data: await context.readLibraryDocumentImage({ nodeId: resolvedNodeId, format, page: query.page }, context.signal) };
  }
  if (operation === 'query' && format !== 'xlsx') throw new AgentDocumentIssue('agent.document.queryFormat');
  const bytes = await context.readLibraryDocument(resolvedNodeId, context.signal);
  const revision = crypto.createHash('sha256').update(bytes).digest('hex');
  if (query.revision && query.revision !== revision) throw new AgentDocumentIssue('agent.document.revisionChanged');
  const result = await runAgentDocument({ source: 'library', format, operation, bytes, page: query.page, sheet: query.sheet,
    range: query.range, filters: query.filters, aggregate: query.aggregate }, context.signal);
  if (operation === 'inspect' || result.statistics) {
    return { ok: true, data: { nodeId: resolvedNodeId, format, ...result } };
  }
  const lines = (result.text || '').split(/\r\n|\n|\r/u);
  if (lines.at(-1) === '') lines.pop();
  const budget = Math.min(AGENT_READ_DEFAULT_OUTPUT_TOKENS, context.readOutputTokenBudget ?? AGENT_READ_DEFAULT_OUTPUT_TOKENS);
  const warnings = result.warnings;
  return { ok: true, data: packAgentTextResult({ lines, revision },
    { path: String(resolvedNodeId), offset: query.offset, column: query.column, limit: query.limit }, budget,
    { nodeId: resolvedNodeId, format, page: result.page, pageCount: result.pageCount, warnings,
      sheet: result.sheet, range: result.range, matchedRows: result.matchedRows, unknownFilterRows: result.unknownFilterRows }).data };
}
const target = {
  type: 'object', additionalProperties: false,
  oneOf: [{ properties: { nodeId: {} }, required: ['nodeId'] }, { properties: { path: {} }, required: ['path'] }],
  properties: {
    nodeId: { type: 'integer', minimum: 1 }, path: { type: 'string', minLength: 2, maxLength: 2048, pattern: '^/' },
    format: { type: 'string', enum: [...AGENT_DOCUMENT_FORMATS] },
  },
} as const;
const page = { type: 'integer', minimum: 1 };
const rows = { ...sheetReadProperties, limit: { type: 'integer', minimum: 1, maximum: 100000 }, revision: { type: 'string' } };
const querySchema = { ...target, properties: {
  ...target.properties, format: { type: 'string', enum: ['xlsx'] }, ...rows, ...sheetQueryProperties,
} };
export const libraryDocumentTools: AgentTool[] = [
  { name: 'library.document.inspect', risk: 'read', description: '用 nodeId 或资料库绝对 path 检查 PDF、DOCX、XLSX、PPTX，返回页数、工作表或解析提示。',
    inputSchema: target, execute: (v, c) => run(v, c, 'inspect') },
  { name: 'library.document.read', risk: 'read', timeoutMs: 60000, description: '读取资料库文档正文。PDF/PPTX 按 page 读取一页，XLSX 可指定 sheet/range。hasMore 时保留条件并按 nextOffset/nextColumn/revision 续读。',
    inputSchema: { ...target, properties: { ...target.properties, page, ...rows } }, execute: (v, c) => run(v, c, 'read') },
  { name: 'library.document.query', risk: 'read', timeoutMs: 60000, description: '按 sheet/range 筛选和统计资料库 XLSX。筛选和统计列用列字母。count 仅统计数值，公式只使用缓存值。hasMore 时保留条件并按 nextOffset/nextColumn/revision 续读。',
    inputSchema: querySchema, execute: (v, c) => run(v, c, 'query') },
  { name: 'library.document.view', registrationId: 'builtin:library.document.view@1', risk: 'read', timeoutMs: 120000, description: '查看资料库 PDF/PPTX 指定页的图像。page 从 1 开始，默认第一页。PPTX 需要可用的 LibreOffice 渲染器。',
    inputSchema: { ...target, properties: { ...target.properties, format: { type: 'string', enum: ['pdf', 'pptx'] }, page } }, execute: (v, c) => run(v, c, 'render') },
];
