import { expect, it } from 'vitest';
import { readCsvWorkbook } from './csv';
import { cellKey, MAX_COLS, MAX_ROWS } from './model';
import { SheetLimitError } from './workbook';

function parse(text: string) {
  return readCsvWorkbook(new TextEncoder().encode(text)).sheet(0);
}

it('opens CSV as a single sheet with literal values, including the first row', async () => {
  const reader = readCsvWorkbook(new TextEncoder().encode('\uFEFF编号,内容,备注\r\n001,"中文, ""测试""",\r\n 1 ,=A2+1,2026-12-15\r\n'));
  expect(reader.book).toMatchObject({ names: ['CSV'], active: 0 });
  const sheet = await reader.sheet(0);
  expect(sheet).toMatchObject({ rows: 3, cols: 3 });
  expect(sheet.cells.get(cellKey(0, 0))).toEqual({ value: '编号' });
  expect(sheet.cells.get(cellKey(1, 0))).toEqual({ value: '001' });
  expect(sheet.cells.get(cellKey(1, 1))).toEqual({ value: '中文, "测试"' });
  expect(sheet.cells.has(cellKey(1, 2))).toBe(false);
  expect(sheet.cells.get(cellKey(2, 0))).toEqual({ value: ' 1 ' });
  expect(sheet.cells.get(cellKey(2, 1))).toEqual({ value: '=A2+1' });
  expect(sheet.cells.get(cellKey(2, 2))).toEqual({ value: '2026-12-15' });
  await expect(reader.sheet(1)).rejects.toThrow();
});

it('preserves quoted line endings and sizes cells without truncating long text', async () => {
  const long = '中文'.repeat(1000);
  const sheet = await parse('"one\r\ntwo\nthree",中文测试内容很长\rend,' + long);
  expect(sheet).toMatchObject({ rows: 2, cols: 2 });
  expect(sheet.cells.get(cellKey(0, 0))?.value).toBe('one\r\ntwo\nthree');
  expect(sheet.cells.get(cellKey(1, 1))?.value).toBe(long);
  expect(sheet.heights.get(0)).toBeGreaterThan(28);
  expect(sheet.widths.get(1)).toBeLessThanOrEqual(360);
});

it('counts empty fields and blank lines without adding a row for the final line ending', async () => {
  expect(await parse('')).toMatchObject({ rows: 0, cols: 0 });
  expect(await parse('\n')).toMatchObject({ rows: 1, cols: 1 });
  const sheet = await parse('a\r\n\r\n,"",b,,');
  expect(sheet).toMatchObject({ rows: 3, cols: 5 });
  expect(sheet.cells.size).toBe(2);
  expect(sheet.cells.get(cellKey(2, 2))?.value).toBe('b');
});

it('decodes Chinese CSV from UTF-16 BOMs and GBK', async () => {
  for (const bytes of [
    Buffer.from('\uFEFF中文,1', 'utf16le'),
    Buffer.from('\uFEFF中文,1', 'utf16le').swap16(),
    Uint8Array.of(0xd6, 0xd0, 0xce, 0xc4, 0x2c, 0x31),
  ]) {
    const sheet = await readCsvWorkbook(bytes).sheet(0);
    expect(sheet.cells.get(cellKey(0, 0))?.value).toBe('中文');
    expect(sheet.cells.get(cellKey(0, 1))?.value).toBe('1');
  }
});

it('rejects malformed data and enforces grid bounds even for empty fields', async () => {
  for (const text of ['a"b', '"a"b', 'a,"unterminated', 'a,\0']) {
    await expect(parse(text)).rejects.toThrow();
  }
  await expect(parse(','.repeat(MAX_COLS))).rejects.toThrow(SheetLimitError);
  await expect(parse('\n'.repeat(MAX_ROWS + 1))).rejects.toThrow(SheetLimitError);
});
