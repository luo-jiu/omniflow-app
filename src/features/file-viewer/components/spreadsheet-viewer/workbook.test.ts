import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { readWorkbook, SheetLimitError } from './workbook';
import { columnName, parseAddress, cellKey } from './model';
import { cellBounds, sheetAxes, visibleCells } from './grid-geometry';

async function fixture() {
  const book = new ExcelJS.Workbook();
  book.views = [{ activeTab: 2, firstSheet: 0, x: 0, y: 0, width: 800, height: 400, visibility: 'visible' }];
  const sheet = book.addWorksheet('Sales & cost');
  book.addWorksheet('Summary').state = 'veryHidden';
  book.addWorksheet('Inventory');
  sheet.mergeCells('A1:D2');
  sheet.getCell('A1').value = 'Quarterly';
  sheet.getCell('B3').value = { richText: [{ text: 'one ' }, { text: '& two' }] };
  sheet.getCell('C3').value = { formula: '1/4', result: 0.25 };
  sheet.getCell('C3').numFmt = '0.0%';
  sheet.getCell('D3').value = { formula: 'A2+B2' };
  sheet.getCell('A4').value = { formula: '1-1', result: 0 };
  sheet.getCell('D4').value = false;
  sheet.getColumn(5).hidden = true;
  sheet.getCell('A5').value = 'Hidden row';
  sheet.getRow(5).hidden = true;
  sheet.getCell('AA50000').value = 'end';
  return new Uint8Array(await book.xlsx.writeBuffer());
}

it('uses the visible workbook order and displays formatted saved values without evaluating formulas', async () => {
  const reader = await readWorkbook(await fixture());
  expect(reader.book).toMatchObject({ names: ['Sales & cost', 'Inventory'], active: 1 });
  const sheet = await reader.sheet(0);
  const value = (row: number, col: number) => sheet.cells.get(cellKey(row, col));
  expect(value(0, 0)?.value).toBe('Quarterly');
  expect(value(2, 1)?.value).toBe('one & two');
  expect(value(2, 2)).toMatchObject({ value: '25.0%', formula: '=1/4' });
  expect(value(2, 3)?.value).toBe('=A2+B2');
  expect(value(3, 0)?.value).toBe('0');
  expect(value(3, 3)?.value).toBe('FALSE');
  expect(value(49999, 26)?.value).toBe('end');
  expect((await reader.sheet(1)).cells.size).toBe(0);
});

it('maps a sparse scrolled viewport without filling hidden rows, columns or merged regions', async () => {
  const sheet = await (await readWorkbook(await fixture())).sheet(0);
  const { x, y } = sheetAxes(sheet);
  expect(x.next(4)).toBe(5);
  expect(y.next(4, -1)).toBe(3);
  expect(y.range(y.size - 56, 56)).toEqual([49998, 49999]);
  const span = cellBounds(sheet, { row: 1, col: 3 });
  expect(span).toEqual({ row: 0, col: 0, bottom: 1, right: 3 });
  expect(visibleCells(sheet, [1], [2, 3])).toEqual([span]);
  expect(visibleCells(sheet, [0, 1], [0, 1, 2, 3])).toEqual([span]);
});

it('supports absolute relationship targets and inline strings without exposing phonetic annotations', async () => {
  const zip = await JSZip.loadAsync(await fixture());
  const rels = 'xl/_rels/workbook.xml.rels';
  const workbook = 'xl/workbook.xml';
  zip.file(workbook, (await zip.file(workbook)!.async('text')).replace('xmlns:r=', 'xmlns:rel=').replace(/r:id=/g, 'rel:id='));
  zip.file(rels, (await zip.file(rels)!.async('text')).replace('Target="worksheets/', 'Target="/xl/worksheets/'));
  zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="4"><c r="D4" t="inlineStr"><is>'
    + '<r><t>&lt;link&gt;</t></r><rPh><t>phonetics</t></rPh><r><t>🙂</t></r></is></c></row></sheetData></worksheet>');
  const reader = await readWorkbook(await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }));
  expect((await reader.sheet(0)).cells.get(cellKey(3, 3))?.value).toBe('<link>🙂');
});

it('rejects malformed input, DTDs and excessive nesting, and only reads the chosen sheet', async () => {
  await expect(readWorkbook(new Uint8Array())).rejects.toThrow();
  const zip = await JSZip.loadAsync(await fixture());
  zip.file('xl/worksheets/sheet1.xml', '<!DOCTYPE worksheet><worksheet/>');
  zip.file('xl/worksheets/sheet3.xml', '<worksheet>' + '<n>'.repeat(130));
  const reader = await readWorkbook(await zip.generateAsync({ type: 'uint8array' }));
  await expect(reader.sheet(0)).rejects.toThrow('Unexpected DTD');
  await expect(reader.sheet(1)).rejects.toThrow(SheetLimitError);
});

it('handles the boundaries of Excel cell addresses without overflow', () => {
  expect(parseAddress(' $aa$50000 ')).toEqual({ row: 49999, col: 26 });
  expect(columnName(16383)).toBe('XFD');
  expect(parseAddress('XFD1048576')).toEqual({ row: 1048575, col: 16383 });
  for (const name of ['A0', '0', 'Z1:B1', 'XFE1', 'A1048577']) expect(parseAddress(name)).toBeUndefined();
});
