import type { AgentTool } from '../agent-tool-registry';
import { getBuiltInAgentComputerTools } from './computer-tools';
import { getBuiltInActionTools } from './directory-create-tool';
import { getBuiltInReadTools } from './file-read-tools';
import { interactionRequestTool } from './interaction-request-tool';
import { libraryBatchTool } from './library-batch-tool';
import { mediaExtractAudioTool } from './media-extract-audio-tool';
import { mediaInspectTool } from './media-inspect-tool';
import { memoryProposeTool } from './memory-propose-tool';
import { operationVerifyTool } from './operation-verify-tool';

// 仅列出在启动时装配的业务工具。Skill 控制工具、宿主和插件能力有各自的注册时机。
export function getBuiltInAgentTools(): AgentTool[] {
  return [
    ...getBuiltInReadTools(), libraryBatchTool, operationVerifyTool, interactionRequestTool,
    memoryProposeTool, mediaInspectTool, mediaExtractAudioTool, ...getBuiltInActionTools(),
    ...getBuiltInAgentComputerTools(),
  ];
}
