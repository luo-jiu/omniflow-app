import type { AgentActionPreview, AgentApprovalDetailKind } from '@/shared/agent/agent.types';

const legacyLabels = {
  'source-file': '来源文件',
  'target-folder': '目标目录',
} satisfies Record<AgentApprovalDetailKind, string>;

/** Read display values from a validated plugin file-output approval, including historical snapshots. */
export function readFileOutputApprovalDetail(preview: AgentActionPreview, kind: AgentApprovalDetailKind) {
  if (!Array.isArray(preview.details)) return;
  const entries = preview.details.filter(detail => typeof detail?.value === 'string' && detail.value.trim());
  const entry = entries.find(detail => detail.kind === kind)
    ?? entries.find(detail => detail.kind === undefined && detail.label === legacyLabels[kind]);
  return entry?.value;
}
