import { cellKey, MAX_COLS, MAX_ROWS, MAX_SHEET_CELLS, MAX_SHEET_TEXT_LENGTH, type BookInfo, type Sheet } from './model';
import { SheetLimitError } from './workbook';

function decodeCsv(bytes: Uint8Array) {
  const decode = (encoding: string) => new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decode('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decode('utf-16be');
  try {
    return decode('utf-8');
  } catch (error) {
    // Only guess a legacy Chinese encoding when the file has no explicit BOM.
    if (!(error instanceof TypeError) || (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf)) throw error;
    return decode('gb18030');
  }
}

// CSV has no layout metadata. Fit short fields and a few explicit line breaks
// without letting a single long note take over the viewport.
function sizeCell(sheet: Sheet, col: number, value: string) {
  const lines = value.split(/\r\n?|\n/, 8);
  const height = 10 + 18 * lines.length;
  if (height > (sheet.heights.get(sheet.rows) ?? 28)) sheet.heights.set(sheet.rows, height);
  for (const line of lines) {
    let width = 16;
    for (const char of line) {
      width += char.charCodeAt(0) < 128 ? 8 : 14;
      if (width >= 360) break;
    }
    if (width > (sheet.widths.get(col) ?? 112)) sheet.widths.set(col, Math.min(360, width));
  }
}

type PreviewBounds = { maxRows: number; maxColumns: number };

function parseCsv(text: string, preview?: PreviewBounds): Sheet {
  if (text.includes('\0')) throw new Error('Invalid CSV data');
  const sheet: Sheet = { rows: 0, cols: 0, widths: new Map(), heights: new Map(), cells: new Map(), merges: [] };
  let cursor = 0, textLength = 0;
  while (cursor < text.length && (!preview || sheet.rows < preview.maxRows)) {
    if (sheet.rows >= MAX_ROWS) throw new SheetLimitError();
    let col = 0;
    for (;;) {
      if (col >= MAX_COLS) throw new SheetLimitError();
      const quoted = text[cursor] === '"';
      if (quoted) cursor++;
      const start = cursor;
      let escapes = 0;
      if (quoted) {
        for (;;) {
          cursor = text.indexOf('"', cursor);
          if (cursor < 0) throw new Error('Unclosed CSV quote');
          if (text[cursor + 1] !== '"') break;
          escapes++;
          cursor += 2;
        }
      } else {
        while (cursor < text.length && text[cursor] !== ',' && text[cursor] !== '\r' && text[cursor] !== '\n') {
          if (text[cursor] === '"') throw new Error('Unexpected CSV quote');
          cursor++;
        }
      }
      if (cursor > start && (!preview || col < preview.maxColumns)) {
        textLength += cursor - start - escapes;
        if (textLength > MAX_SHEET_TEXT_LENGTH || sheet.cells.size >= MAX_SHEET_CELLS) throw new SheetLimitError();
        const raw = text.slice(start, cursor);
        const value = escapes ? raw.replace(/""/g, '"') : raw;
        sheet.cells.set(cellKey(sheet.rows, col), { value });
        sizeCell(sheet, col, value);
      }
      if (quoted) cursor++;
      col++;
      if (text[cursor] !== ',') break;
      cursor++;
    }
    sheet.cols = Math.max(sheet.cols, col);
    sheet.rows++;
    if (text[cursor] === '\r') {
      cursor++;
      if (text[cursor] === '\n') cursor++;
    } else if (text[cursor] === '\n') cursor++;
    else if (cursor < text.length) throw new Error('Unexpected data after CSV quote');
  }
  return sheet;
}

export function readCsvWorkbook(bytes: Uint8Array, preview?: PreviewBounds) {
  const book: BookInfo = { names: ['CSV'], active: 0, styles: [] };
  return {
    book,
    async sheet(index: number) {
      if (index !== 0) throw new Error('Invalid CSV sheet');
      return parseCsv(decodeCsv(bytes), preview);
    },
  };
}
