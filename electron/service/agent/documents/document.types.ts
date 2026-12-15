export const AGENT_DOCUMENT_FORMATS = ['pdf', 'docx', 'xlsx', 'pptx'] as const;
export const SHEET_FILTER_OPERATORS = ['eq', 'contains', 'gt', 'gte', 'lt', 'lte'] as const;
export const SHEET_AGGREGATIONS = ['sum', 'average', 'min', 'max', 'count'] as const;

export type AgentDocumentFormat = typeof AGENT_DOCUMENT_FORMATS[number];
export interface AgentSheetFilter { column: string; operator: typeof SHEET_FILTER_OPERATORS[number]; value: string | number | boolean }
export interface AgentSheetAggregate { column: string; operation: typeof SHEET_AGGREGATIONS[number] }
export interface AgentDocumentJob {
  source?: 'attachment' | 'library';
  format: AgentDocumentFormat;
  operation: 'inspect' | 'read' | 'render' | 'query';
  bytes: Uint8Array;
  page?: number;
  sheet?: string;
  range?: string;
  filters?: AgentSheetFilter[];
  aggregate?: AgentSheetAggregate;
}
export interface AgentDocumentResult {
  pageCount?: number;
  page?: number;
  text?: string;
  png?: Uint8Array;
  width?: number;
  height?: number;
  warnings?: string[];
  sheets?: Array<{ name: string; rowCount: number; columnCount: number; state: string }>;
  sheet?: string;
  range?: string;
  matchedRows?: number;
  unknownFilterRows?: number;
  statistics?: { operation: string; value: number | null; numericCount: number; missingCachedValues: number; excludedValues: number; complete: boolean };
  renderAllowed?: boolean;
}
