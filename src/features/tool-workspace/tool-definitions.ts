export const BUILT_IN_TOOL_DEFINITIONS = [
  { id: 'ai-services', title: 'AI 服务配置', icon: 'settings' },
  { id: 'qqmusic-lyrics', title: 'QQ 音乐歌词', icon: 'media-hub' },
  { id: 'subtitle-translation', title: 'AI 字幕翻译', icon: 'captions' },
  { id: 'media-processing', title: '媒体处理', titleKey: 'media.capture.title', icon: 'film' },
] as const;
export const TOOL_WORKSPACE_TOOL_IDS = Object.freeze(BUILT_IN_TOOL_DEFINITIONS.map(tool => tool.id));
export type BuiltInToolId = typeof BUILT_IN_TOOL_DEFINITIONS[number]['id'];
export type ToolWorkspaceToolId = BuiltInToolId | `${string}.${string}`;

export function normalizeToolId(value: unknown): ToolWorkspaceToolId | undefined {
  if (value === 'media-file-processing') return 'media-processing';
  if (typeof value === 'string' && (TOOL_WORKSPACE_TOOL_IDS.includes(value as BuiltInToolId)
    || (value.length <= 128 && /^[a-z0-9]+(?:[.-][a-z0-9]+)*\.[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(value)))) {
    return value as ToolWorkspaceToolId;
  }
}
