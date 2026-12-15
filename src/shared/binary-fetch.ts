// Leave room for a short document while two large documents are decoding.
export const MAX_CANCELLABLE_BINARY_READS = 3;
export const BINARY_READ_TIMEOUT_MS = 60_000;

export interface BinaryFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  maxBytes?: number;
  timeoutMs?: number;
  /** A new UUID for a cancellable read in the current workspace document. */
  requestId?: string;
}
