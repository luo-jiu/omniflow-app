// Electron 支持 JSON 源文本访问。保留插件数值的原始表示，避免大整数被 Number 舍入。
export function readEditableNodeViewMeta(raw?: string | null): Record<string, unknown> {
  if (!raw?.trim()) return {};
  if (!raw.trimStart().startsWith('{')) throw new Error('节点元信息应为对象');
  const { rawJSON } = JSON as JSON & { rawJSON?: (source: string) => unknown };
  const meta = JSON.parse(raw, (_key, value, context?: { source?: string }) => {
    if (typeof value !== 'number') return value;
    if (context?.source && rawJSON) return rawJSON(context.source);
    if (!Number.isSafeInteger(value)) throw new Error('无法安全保留集合元信息数值');
    return value;
  });
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('集合元信息格式异常');
  // 旧标签投影由服务端在持锁时保留，客户端不回写。
  delete meta.tagIds;
  delete meta.tag;
  return meta;
}
