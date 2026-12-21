import { expect, it } from 'vitest';
import { resolvePreviewFileType, XLSX_MIME_TYPE } from '@/utils/preview-file-type';
import { resolveNodeFileIdentity } from './resolver';

it('identifies Excel workbooks by extension, full name, MIME type or detected kind', () => {
  const mimeType = `${XLSX_MIME_TYPE.toUpperCase()}; charset=binary`;
  expect(resolvePreviewFileType(mimeType)).toBe('spreadsheet');
  for (const input of [{ ext: '.XLSX' }, { name: 'Q4.2026.xlsx' }, { mimeType }, { detectedKind: 'spreadsheet' as const }]) {
    expect(resolveNodeFileIdentity(input)).toMatchObject({ previewKind: 'spreadsheet', iconKind: 'table' });
  }
  expect(resolveNodeFileIdentity({ ext: 'xlsx', contentKindOverride: 'other' }).previewKind).toBe('other');
  expect(resolveNodeFileIdentity({ ext: 'xls', mimeType: 'application/vnd.ms-excel' }).previewKind).toBe('other');
  expect(resolveNodeFileIdentity({ name: 'Book.xlsx', ext: 'zip' }).previewKind).toBe('other');
});
