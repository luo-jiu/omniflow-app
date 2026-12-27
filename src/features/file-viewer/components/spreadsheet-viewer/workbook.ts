import JSZip from 'jszip';
import { SaxesParser } from 'saxes';
import { formatNumber, styleReader, type SheetStyle } from './formats';
import { cellKey, MAX_COLS, MAX_ROWS, MAX_SHEET_CELLS, MAX_SHEET_TEXT_LENGTH, parseAddress, type BookInfo, type Cell, type Sheet } from './model';

const MiB = 1024 * 1024;
export class SheetLimitError extends Error {}
function check(ok: boolean) {
  if (!ok) throw new SheetLimitError();
}

type XmlReader = {
  open?(name: string, attrs: Record<string, string>): void;
  text?(value: string): void;
  close?(name: string): void;
};

// Stream only workbook parts. Neither attachments nor relationships are fetched or extracted to disk.
async function xml(zip: JSZip, path: string, limit: number, reader: XmlReader) {
  const entry = zip.file(path);
  if (!entry) throw new Error('Missing workbook part');
  const parser = new SaxesParser();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const local = (name: string) => name.slice(name.indexOf(':') + 1);
  let size = 0, depth = 0;
  parser.on('doctype', () => { throw new Error('Unexpected DTD'); });
  parser.on('opentag', tag => {
    check(++depth <= 128);
    reader.open?.(local(tag.name), tag.attributes);
  });
  parser.on('closetag', tag => {
    depth--;
    reader.close?.(local(tag.name));
  });
  if (reader.text) {
    parser.on('text', reader.text);
    parser.on('cdata', reader.text);
  }
  // JSZip exposes the chunk reader at runtime but omits it on JSZipObject's declaration.
  const stream = (entry as JSZip.JSZipObject & {
    internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
  }).internalStream('uint8array');
  await new Promise<void>((resolve, reject) => {
    let failed = false;
    stream.on('data', bytes => {
      if (failed) return;
      try {
        size += bytes.byteLength;
        check(size <= limit);
        parser.write(decoder.decode(bytes, { stream: true }));
      } catch (error) {
        failed = true;
        stream.pause();
        reject(error);
      }
    }).on('error', reject).on('end', resolve).resume();
  });
  parser.write(decoder.decode()).close();
}

const truthy = (s?: string) => s === '1' || s === 'true';

async function readStrings(zip: JSZip, partLimit: number) {
  const strings: string[] = [];
  if (!zip.file('xl/sharedStrings.xml')) return strings;
  let value = '', text = false, phonetic = false;
  await xml(zip, 'xl/sharedStrings.xml', Math.min(96 * MiB, partLimit), {
    open(tag) {
      if (tag === 'si') value = '';
      if (tag === 'rPh') phonetic = true;
      if (tag === 't') text = !phonetic;
    },
    text(s) { if (text) value += s; },
    close(tag) {
      if (tag === 't') text = false;
      if (tag === 'rPh') phonetic = false;
      if (tag === 'si') {
        check(strings.length < 1_000_000);
        strings.push(value);
      }
    },
  });
  return strings;
}

export async function readWorkbook(bytes: Uint8Array, partLimit = Infinity) {
  const zip = await JSZip.loadAsync(bytes);
  check(Object.keys(zip.files).length <= 16_384);
  const targets = new Map<string, string>();
  await xml(zip, 'xl/_rels/workbook.xml.rels', Math.min(4 * MiB, partLimit), {
    open(tag, attrs) {
      if (tag !== 'Relationship' || attrs.TargetMode === 'External' || !attrs.Type?.endsWith('/worksheet')) return;
      const path = attrs.Target.startsWith('/') ? attrs.Target.slice(1) : 'xl/' + attrs.Target;
      if (/^xl\/worksheets\/[^/\\]+\.xml$/i.test(path)) targets.set(attrs.Id, path);
    },
  });
  const names: string[] = [], paths: string[] = [];
  let date1904 = false, current = 0, tab = 0, active = 0;
  await xml(zip, 'xl/workbook.xml', Math.min(8 * MiB, partLimit), {
    open(tag, attrs) {
      if (tag === 'workbookPr') date1904 = truthy(attrs.date1904);
      if (tag === 'workbookView') current = Number(attrs.activeTab ?? 0);
      if (tag !== 'sheet') return;
      const selected = current === tab++;
      if (attrs.state && attrs.state !== 'visible') return;
      const id = attrs['r:id'] ?? Object.entries(attrs).find(([name]) => name.endsWith(':id'))?.[1];
      const path = id && targets.get(id);
      if (!path) return;
      check(names.length < 1024);
      if (selected) active = names.length;
      names.push(attrs.name);
      paths.push(path);
    },
  });
  if (!names.length) throw new Error('No visible worksheets');
  const strings = await readStrings(zip, partLimit);
  const style = styleReader();
  if (zip.file('xl/styles.xml')) await xml(zip, 'xl/styles.xml', Math.min(16 * MiB, partLimit), style);
  const book: BookInfo = { names, active, styles: style.styles };
  return {
    book,
    sheet: (index: number) => readSheet(zip, paths[index], strings, book.styles, date1904, partLimit),
  };
}

// Grid previews can run concurrently. Restrict each inflated XML part and keep
// full cell maps, formulas and styles inside the worker.
export async function readWorkbookThumbnail(bytes: Uint8Array, maxRows: number, maxColumns: number) {
  const workbook = await readWorkbook(bytes, 4 * MiB);
  const rows = previewSheetRows(await workbook.sheet(0), maxRows, maxColumns, 32);
  return rows.some(row => row.some(Boolean)) ? rows : null;
}

export function previewSheetRows(sheet: Sheet, maxRows: number, maxColumns: number, maxChars: number) {
  const rows: string[][] = [];
  for (let r = 0; r < sheet.rows && rows.length < maxRows; r++) {
    if (sheet.heights.get(r) === 0) continue;
    const cells: string[] = [];
    for (let c = 0; c < sheet.cols && cells.length < maxColumns; c++) {
      if (sheet.widths.get(c) === 0) continue;
      const value = sheet.cells.get(cellKey(r, c))?.value ?? '';
      cells.push(Array.from(value.slice(0, maxChars * 2)).slice(0, maxChars).join(''));
    }
    rows.push(cells);
  }
  return rows;
}

async function readSheet(zip: JSZip, path: string, strings: string[], styles: SheetStyle[], date1904: boolean, partLimit: number) {
  const sheet: Sheet = { rows: 0, cols: 0, widths: new Map(), heights: new Map(), cells: new Map(), merges: [] };
  let row = -1, col = -1, style = 0, type = '', value = '', formula: string | undefined;
  let field = '', inCell = false, phonetic = false, textLength = 0, colDefinitions = 0;
  function extend(r: number, c: number) {
    sheet.rows = Math.max(sheet.rows, r + 1);
    sheet.cols = Math.max(sheet.cols, c + 1);
  }
  function store() {
    if (!value && !formula && !style) return;
    const cell: Cell = { value };
    if (style) cell.style = style;
    if (formula) cell.formula = '=' + formula;
    if (value && type === 's') cell.value = strings[Number(value)] ?? '';
    else if (value && type === 'b') cell.value = truthy(value) ? 'TRUE' : 'FALSE';
    else if (value && (!type || type === 'n') && Number.isFinite(Number(value))) {
      cell.numeric = true;
      cell.value = formatNumber(Number(value), styles[style]?.format, date1904);
    } else if (!value && formula) cell.value = cell.formula!;
    textLength += cell.value.length + (cell.formula?.length ?? 0);
    check(textLength <= MAX_SHEET_TEXT_LENGTH && sheet.cells.size < MAX_SHEET_CELLS);
    sheet.cells.set(cellKey(row, col), cell);
    extend(row, col);
  }
  await xml(zip, path, Math.min(192 * MiB, partLimit), {
    open(tag, attrs) {
      if (tag === 'col') {
        const first = Number(attrs.min) - 1, end = Number(attrs.max);
        if (!Number.isInteger(first) || !Number.isInteger(end) || first < 0 || end > MAX_COLS || first >= end) return;
        colDefinitions += end - first;
        check(colDefinitions <= MAX_COLS * 16);
        const width = truthy(attrs.hidden) ? 0 : Math.min(540, Math.max(42, Math.round(Number(attrs.width) * 8 + 12)));
        if (Number.isFinite(width)) for (let i = first; i < end; i++) sheet.widths.set(i, width);
      } else if (tag === 'row') {
        row = attrs.r ? Number(attrs.r) - 1 : row + 1;
        col = -1;
        check(Number.isInteger(row) && row >= 0 && row < MAX_ROWS);
        if (truthy(attrs.hidden)) sheet.heights.set(row, 0);
        else if (Number(attrs.ht) > 0) sheet.heights.set(row, Math.min(300, Math.max(28, Math.round(Number(attrs.ht) * 4 / 3))));
      } else if (tag === 'c') {
        const point = attrs.r ? parseAddress(attrs.r) : undefined;
        if ((attrs.r && !point) || row < 0) throw new Error('Invalid cell address');
        col = point?.col ?? col + 1;
        check(col < MAX_COLS);
        inCell = true;
        style = Number(attrs.s) || 0;
        type = attrs.t || '';
        field = value = '';
        formula = undefined;
      } else if (tag === 'rPh') phonetic = true;
      else if (inCell && !phonetic && (tag === 'f' || tag === 'v' || tag === 't')) field = tag;
      else if (tag === 'mergeCell') {
        const [from, to] = attrs.ref.split(':').map(parseAddress);
        if (!from || !to || to.row < from.row || to.col < from.col) return;
        check(sheet.merges.length < 50_000);
        sheet.merges.push({ ...from, bottom: to.row, right: to.col });
        extend(to.row, to.col);
      }
    },
    text(s) {
      if (field === 'f') formula = (formula ?? '') + s;
      else if (field) value += s;
    },
    close(tag) {
      if (field === tag) field = '';
      if (tag === 'rPh') phonetic = false;
      if (tag === 'c') { store(); inCell = false; }
    },
  });
  return sheet;
}
