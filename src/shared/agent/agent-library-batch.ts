export const AGENT_LIBRARY_BATCH_OPERATIONS = Object.freeze([
  'file.rename', 'file.move', 'file.copy', 'tag.update', 'node.configure',
] as const);
export type AgentLibraryBatchOperation = typeof AGENT_LIBRARY_BATCH_OPERATIONS[number];
export const AGENT_LIBRARY_BATCH_LIMITS = Object.freeze({ minItems: 1, maxItems: 50 });

type AgentLibraryBatchAction = Record<string, unknown> & (
  | { operation: 'tag.update'; nodeId: number; path?: never }
  | { operation: Exclude<AgentLibraryBatchOperation, 'tag.update'> }
);

// Main may receive an implicit library. Renderer also checks the ID stamped by main.
export function hasAgentLibraryBatchScope(
  value: unknown, libraryId: number | undefined,
): value is { libraryId?: number; actions: readonly unknown[] } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  const { minItems, maxItems } = AGENT_LIBRARY_BATCH_LIMITS;
  return Number.isSafeInteger(libraryId) && Number(libraryId) > 0
    && (input.libraryId === undefined || input.libraryId === libraryId)
    && Array.isArray(input.actions) && input.actions.length >= minItems && input.actions.length <= maxItems;
}

// Each child validates its own parameters. Tags must identify the same node during authorization and execution.
export function isAgentLibraryBatchAction(value: unknown): value is AgentLibraryBatchAction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return AGENT_LIBRARY_BATCH_OPERATIONS.some(operation => operation === item.operation)
    && (item.operation !== 'tag.update'
      || (item.path === undefined && Number.isSafeInteger(item.nodeId) && Number(item.nodeId) > 0));
}
