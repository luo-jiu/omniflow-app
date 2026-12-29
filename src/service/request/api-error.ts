export interface ApiErrorDetails {
  readonly code?: string;
  readonly message?: string;
  readonly reason?: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly requestId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readApiErrorDetails(body: unknown): ApiErrorDetails {
  if (!isRecord(body)) return {};
  return {
    code: typeof body.code === 'string' || typeof body.code === 'number' ? String(body.code) : undefined,
    message: typeof body.message === 'string' ? body.message : undefined,
    reason: typeof body.reason === 'string' && body.reason ? body.reason : undefined,
    params: isRecord(body.params) ? body.params : undefined,
    requestId: typeof body.request_id === 'string' && body.request_id ? body.request_id : undefined,
  };
}

/** Preserve API diagnostics separately from presentation. Existing consumers can keep using status and apiCode. */
export class ApiResponseError extends Error {
  override name = 'ApiResponseError';

  constructor(message: string, readonly status: number, readonly apiCode?: string, readonly apiDetails?: ApiErrorDetails) {
    super(message);
  }
}

export function resolveApiFailureKind(error: ApiResponseError): 'node-name-conflict' | 'library-locked' | 'invalid-file-label' | 'retired-tag-transfer' | undefined {
  if (error.status === 409 && error.apiDetails?.reason === 'RETIRED_TAG_TRANSFER') return 'retired-tag-transfer';
  if (error.status === 400 && error.apiDetails?.reason === 'INVALID_FILE_LABEL') return 'invalid-file-label';
  if (error.status === 409 && error.apiCode === 'A000001') {
    const { reason, message } = error.apiDetails ?? {};
    // Old servers sent this exact public message and no reason. Shared 409 codes also represent unrelated conflicts.
    if (reason === 'NODE_NAME_CONFLICT' || (!reason && message === '同一目录下已存在同名节点')) return 'node-name-conflict';
  }
  if (error.status === 423 && error.apiCode === 'LIBRARY_LOCKED') return 'library-locked';
}
