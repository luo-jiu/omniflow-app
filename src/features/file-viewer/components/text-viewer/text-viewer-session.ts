import { textRevision } from '@/service/request/text-resource-codec';

export const TEXT_VIEWER_SESSION_SCHEMA_VERSION = 1;
export const TEXT_VIEWER_SESSION_ESTIMATED_BYTES = 512;
export const DEFAULT_TEXT_INDENT_SIZE = 4;

export type TextIndentSize = 2 | 4;

export interface TextViewerSessionSnapshot {
  fontSize: number;
  indentSize: TextIndentSize;
  wordWrap: boolean;
  selectionAnchor: number;
  selectionHead: number;
  topLine: number;
  topLineOffset: number;
  scrollTop: number;
  scrollLeft: number;
  markdown?: { source: boolean; top: number; left: number };
}

function readFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function normalizeNonNegativeInteger(value: number): number {
  return Math.max(Math.round(value), 0);
}

function normalizeNonNegativeNumber(value: number): number {
  return Math.max(value, 0);
}

export function parseTextViewerSessionSnapshot(value: unknown): TextViewerSessionSnapshot | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Partial<TextViewerSessionSnapshot>;
  const fontSize = readFiniteNumber(candidate.fontSize);
  const selectionAnchor = readFiniteNumber(candidate.selectionAnchor);
  const selectionHead = readFiniteNumber(candidate.selectionHead);
  const topLine = readFiniteNumber(candidate.topLine);
  const topLineOffset = readFiniteNumber(candidate.topLineOffset);
  const scrollTop = readFiniteNumber(candidate.scrollTop);
  const scrollLeft = readFiniteNumber(candidate.scrollLeft);
  const preview = candidate.markdown;
  if (
    fontSize == null
    || fontSize <= 0
    || typeof candidate.wordWrap !== 'boolean'
    || selectionAnchor == null
    || selectionHead == null
    || topLine == null
    || topLine < 1
    || topLineOffset == null
    || scrollTop == null
    || scrollLeft == null
  ) {
    return null;
  }
  return {
    fontSize,
    indentSize: candidate.indentSize === 2 ? 2 : DEFAULT_TEXT_INDENT_SIZE,
    wordWrap: candidate.wordWrap,
    selectionAnchor: normalizeNonNegativeInteger(selectionAnchor),
    selectionHead: normalizeNonNegativeInteger(selectionHead),
    topLine: Math.max(Math.round(topLine), 1),
    topLineOffset: normalizeNonNegativeNumber(topLineOffset),
    scrollTop: normalizeNonNegativeNumber(scrollTop),
    scrollLeft: normalizeNonNegativeNumber(scrollLeft),
    ...(preview && typeof preview.source === 'boolean' ? { markdown: {
      source: preview.source,
      top: normalizeNonNegativeNumber(readFiniteNumber(preview.top) ?? 0),
      left: normalizeNonNegativeNumber(readFiniteNumber(preview.left) ?? 0),
    } } : {}),
  };
}

export async function createTextContentRevision(content: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto is unavailable');
  }
  const bytes = new TextEncoder().encode(content);
  return textRevision(bytes);
}
