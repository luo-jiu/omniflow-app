import messages from '../i18n/locales/zh-CN/agent.json';
import type { MessageKey } from '../i18n';

// Worker、主进程及持久化回执只传可识别的原因。界面按当前语言渲染，模型诊断保持原始文字。
const issueKeys = [
  'agent.document.invalidTarget', 'agent.document.targetMissing', 'agent.document.formatMissing',
  'agent.document.viewFormat', 'agent.document.queryFormat', 'agent.document.revisionChanged',
  'agent.document.unavailable', 'agent.document.imageUnavailable', 'agent.document.sheetMissing',
  'agent.document.filterUnsupported', 'agent.document.aggregateUnsupported',
] as const satisfies readonly MessageKey[];

type DocumentIssueKey = typeof issueKeys[number];

export function isAgentDocumentIssueKey(key: unknown): key is DocumentIssueKey {
  return issueKeys.some(allowed => allowed === key);
}

export class AgentDocumentIssue extends Error {
  constructor(readonly key: DocumentIssueKey) {
    super(messages[key]);
  }
}
