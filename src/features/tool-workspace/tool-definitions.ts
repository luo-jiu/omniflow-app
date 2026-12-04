export const BUILT_IN_TOOL_DEFINITIONS = [
  { id: 'ai-services', title: 'AI 服务配置', icon: 'settings' },
  { id: 'qqmusic-lyrics', title: 'QQ 音乐歌词', icon: 'media-hub' },
  { id: 'subtitle-translation', title: 'AI 字幕翻译', icon: 'captions' },
  { id: 'media-file-processing', title: '媒体文件处理', icon: 'film' },
  { id: 'media-processing', title: '资源捕获处理', icon: 'focus' },
] as const;
export const TOOL_WORKSPACE_TOOL_IDS = Object.freeze(BUILT_IN_TOOL_DEFINITIONS.map(tool => tool.id));
export type BuiltInToolId = typeof BUILT_IN_TOOL_DEFINITIONS[number]['id'];
export type ToolWorkspaceToolId = BuiltInToolId | `${string}.${string}`;

export function isStoredToolId(value: unknown): value is ToolWorkspaceToolId {
  return typeof value === 'string' && (TOOL_WORKSPACE_TOOL_IDS.includes(value as BuiltInToolId)
    || (value.length <= 128 && /^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(value)));
}
