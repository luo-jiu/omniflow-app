type TextSave = { nodeId: number; libraryId: number; content: string; expectedStorageKey?: string };

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim();
}

function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

// Check the raw conditional response before the read-side normalizer can infer a file
// or coerce an ID. The same node may have been renamed or moved during the save.
export function assertTextSaveReceipt(body: unknown, input: TextSave) {
  const node = record(body) && body.code === '0' && !body.dryRun
    && (body.success === undefined || body.success === true) && body.data;
  if (!record(node) || node.dryRun || node.type !== 'file'
    || !positiveId(node.id) || node.id !== input.nodeId || !positiveId(node.libraryId) || node.libraryId !== input.libraryId
    || !nonBlank(node.name) || !positiveId(node.parentId) || node.parentId === node.id
    || !nonBlank(node.storageKey) || node.storageKey.trim() === input.expectedStorageKey
    || !nonBlank(node.storageProvider) || !nonBlank(node.storageBucket) || !nonBlank(node.mimeType)
    || (node.storageBucketInferred !== undefined && node.storageBucketInferred !== false)
    // Go omits fileSize on the domain node only when the byte count is zero.
    || (node.fileSize === undefined ? input.content !== '' : node.fileSize !== new TextEncoder().encode(input.content).byteLength)) {
    throw new Error('文件内容保存响应数据异常');
  }
}
