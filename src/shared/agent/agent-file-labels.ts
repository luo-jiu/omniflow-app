import type { AgentLibraryQuery } from './agent-library-query';

const queryFields = new Set<string>([
  'scope', 'glob', 'kind', 'nodeId', 'directoryId', 'path', 'basePath', 'keyword', 'nodeType', 'tagIds', 'tagMatchMode', 'limit', 'cursor',
] satisfies Array<keyof AgentLibraryQuery | 'scope' | 'glob'>);

/** 旧计划和恢复的 IPC 请求也须校验，不能丢弃条件后执行更宽的查询。 */
export function validFileLabelSearch(query: {
  tagIds?: number[]; tagMatchMode?: 'ANY' | 'ALL'; kind?: string; scope?: string;
}): boolean {
  if (Object.keys(query).some(key => !queryFields.has(key))) return false;
  if (query.scope !== undefined && query.scope !== 'library' && query.scope !== 'host') return false;
  const { tagIds, tagMatchMode } = query;
  if (tagIds === undefined) return tagMatchMode === undefined;
  return (query.kind === undefined || query.kind === 'search') && query.scope !== 'host'
    && (tagMatchMode === undefined || tagMatchMode === 'ANY' || tagMatchMode === 'ALL')
    && Array.isArray(tagIds) && tagIds.length > 0 && tagIds.length <= 50
    && tagIds.every(positiveId);
}

function positiveId(value: unknown): boolean {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

export function validFileLabelDelta(input: { addTagIds?: unknown; removeTagIds?: unknown }): boolean {
  const { addTagIds = [], removeTagIds = [] } = input;
  if (!Array.isArray(addTagIds) || !Array.isArray(removeTagIds) || addTagIds.length > 100 || removeTagIds.length > 100) return false;
  const ids = [...addTagIds, ...removeTagIds];
  return ids.length > 0 && ids.every(positiveId) && new Set(ids).size === ids.length;
}
