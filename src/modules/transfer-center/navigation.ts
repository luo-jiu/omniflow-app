export type TransferSection = 'upload' | 'copy' | 'migration';
export type TransferSelection = { section: TransferSection; operationId?: string; targetLibraryId?: number };

function positiveId(value: string | null) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function readTransferSelection(params: URLSearchParams): TransferSelection | null {
  const section = params.get('tasks');
  if (section === 'upload' || section === 'migration') return { section };
  if (section !== 'copy') return null;
  const operationId = params.get('operationId');
  return operationId
    ? { section, operationId, targetLibraryId: positiveId(params.get('targetLibraryId')) }
    : { section };
}

export function libraryTransferPath(libraryId: number, selection: TransferSelection) {
  const params = new URLSearchParams({ tasks: selection.section });
  if (selection.section === 'copy' && selection.operationId) {
    params.set('operationId', selection.operationId);
    params.set('targetLibraryId', String(selection.targetLibraryId ?? libraryId));
  }
  return `/libraries/${libraryId}?${params}`;
}

export function legacyTransferDestination(search: string) {
  const params = new URLSearchParams(search);
  const libraryId = positiveId(params.get('libraryId'));
  if (!libraryId) return '/libraries';
  params.set('tasks', params.get('tab') ?? 'upload');
  return libraryTransferPath(libraryId, readTransferSelection(params) ?? { section: 'upload' });
}
