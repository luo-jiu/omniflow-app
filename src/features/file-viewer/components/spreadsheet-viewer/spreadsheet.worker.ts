import { decodeBase64 } from '@/service/request/text-resource-codec';
import { readCsvWorkbook } from './csv';
import { readWorkbook, readWorkbookThumbnail, SheetLimitError } from './workbook';
import type { SpreadsheetReply, SpreadsheetRequest } from './model';

let workbook: Awaited<ReturnType<typeof readWorkbook>>;
let latest: number | undefined;
let reading = false;

function send(data: SpreadsheetReply) { self.postMessage(data); }

function report(error: unknown, index?: number) {
  send({ index, error: error instanceof SheetLimitError || error instanceof RangeError ? 'large' : 'invalid' });
}

export type ThumbnailRequest = { thumbnail: string; maxRows: number; maxColumns: number };

self.onmessage = async ({ data }: MessageEvent<SpreadsheetRequest | ThumbnailRequest>) => {
  if ('thumbnail' in data) {
    try {
      self.postMessage(await readWorkbookThumbnail(decodeBase64(data.thumbnail), data.maxRows, data.maxColumns));
    } catch {
      self.postMessage(null);
    }
    return;
  }
  if ('bytes' in data) {
    try {
      const bytes = typeof data.bytes === 'string' ? decodeBase64(data.bytes) : data.bytes;
      workbook = data.format === 'csv' ? readCsvWorkbook(bytes) : await readWorkbook(bytes);
      send({ book: workbook.book });
    } catch (error) {
      report(error);
    }
    return;
  }
  // Finish one parse at a time. Fast tab changes only queue the most recent sheet.
  latest = data.index;
  if (reading) return;
  reading = true;
  while (latest !== undefined) {
    const index = latest;
    latest = undefined;
    try {
      const sheet = await workbook.sheet(index);
      if (latest === undefined) send({ index, sheet });
    } catch (error) {
      if (latest === undefined) report(error, index);
    }
  }
  reading = false;
};
