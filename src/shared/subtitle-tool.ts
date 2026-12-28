export const MAX_SUBTITLE_TOOL_BYTES = 8 * 1024 * 1024

export type SubtitleToolRequest = {
  url: string
  fileName: string
  libraryId: number
  taskId: string
} & (
  | { operation: 'extract'; streamIndex: number }
  | { operation: 'add'; format: 'srt' | 'vtt' | 'ass' | 'ssa'; text: string; language?: string }
)

export type SubtitleToolResult =
  | { status: 'saved'; fileName: string }
  | { status: 'cancelled' | 'failed' | 'unavailable' | 'exists' }
