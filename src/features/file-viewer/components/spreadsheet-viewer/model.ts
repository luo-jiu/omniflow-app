import type { SheetStyle } from './formats';

export const MAX_COLS = 16_384;
export const MAX_ROWS = 1_048_576;
export const MAX_SHEET_CELLS = 1_000_000;
export const MAX_SHEET_TEXT_LENGTH = 32 * 1024 * 1024;

export interface Point { row: number; col: number }
export interface Merge extends Point { bottom: number; right: number }
export interface Cell {
  value: string;
  numeric?: boolean;
  formula?: string;
  style?: number;
}

export interface Sheet {
  rows: number;
  cols: number;
  heights: Map<number, number>;
  widths: Map<number, number>;
  cells: Map<number, Cell>;
  merges: Merge[];
}

export interface BookInfo {
  names: string[];
  styles: SheetStyle[];
  active: number;
}

export type SpreadsheetRequest = { bytes: Uint8Array | string; format: 'xlsx' | 'csv' } | { index: number };
export type SpreadsheetReply = { book: BookInfo } | { index: number; sheet: Sheet } | { index?: number; error: 'invalid' | 'large' };

export function cellKey(row: number, col: number) {
  return row * MAX_COLS + col;
}

export function columnName(col: number) {
  let name = '';
  for (let i = col + 1; i > 0; i = Math.floor((i - 1) / 26)) {
    name = String.fromCharCode(65 + (i - 1) % 26) + name;
  }
  return name;
}

export function parseAddress(input: string): Point | undefined {
  const part = /^\$?([A-Z]{1,3})\$?([1-9]\d{0,6})$/.exec(input.trim().toUpperCase());
  if (!part) return;
  let col = 0;
  for (const char of part[1]) col = col * 26 + char.charCodeAt(0) - 64;
  const row = Number(part[2]);
  if (col <= MAX_COLS && row <= MAX_ROWS) return { row: row - 1, col: col - 1 };
}
