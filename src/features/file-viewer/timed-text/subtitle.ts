export interface TimedTextCue {
  id: string;
  start: number;
  end: number;
  lines: string[];
  segmentLines?: TimedTextSegment[][];
}

export interface TimedTextSegment {
  text: string;
  start: number;
  end: number;
}

export interface LyricMetadata {
  artist?: string;
  title?: string;
  album?: string;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 100);
}

function getTextUnitCount(text: string): number {
  return Math.max(Array.from(text).length, 1);
}

function normalizeSubtitleText(raw: string): string {
  return raw.replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n').trim();
}

function parseSubtitleTimestamp(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;

  const parts = normalized.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  const secondsPart = Number(parts[parts.length - 1]);
  const minutesPart = Number(parts[parts.length - 2]);
  const hoursPart = parts.length === 3 ? Number(parts[0]) : 0;

  if ([hoursPart, minutesPart, secondsPart].some(value => Number.isNaN(value) || value < 0)) {
    return null;
  }

  return (hoursPart * 3600) + (minutesPart * 60) + secondsPart;
}

function parseSubtitleBlock(block: string, index: number): TimedTextCue | null {
  const lines = block
    .split('\n')
    .map(line => line.trimEnd())
    .filter(line => line.trim().length > 0);

  if (lines.length === 0) return null;

  const timelineIndex = lines.findIndex(line => line.includes('-->'));
  if (timelineIndex < 0) return null;

  const [rawStart = '', rawEndWithSettings = ''] = lines[timelineIndex].split('-->');
  const rawEnd = rawEndWithSettings.trim().split(/\s+/u)[0] ?? '';
  const start = parseSubtitleTimestamp(rawStart);
  const end = parseSubtitleTimestamp(rawEnd);

  if (start === null || end === null || end <= start) {
    return null;
  }

  const textLines = lines
    .slice(timelineIndex + 1)
    .map(line => line.trim())
    .filter(Boolean);

  if (textLines.length === 0) {
    return null;
  }

  return {
    id: `subtitle-cue-${index}-${start}-${end}`,
    start,
    end,
    lines: textLines,
  };
}

function parseSrtOrVttSubtitle(raw: string): TimedTextCue[] {
  const normalized = normalizeSubtitleText(raw);
  if (!normalized) return [];

  const blocks = normalized
    .replace(/^WEBVTT[\t ]*\n/iu, '')
    .split(/\n{2,}/u)
    .map(block => block.trim())
    .filter(Boolean);

  return blocks
    .map((block, index) => parseSubtitleBlock(block, index))
    .filter((item): item is TimedTextCue => Boolean(item))
    .sort((left, right) => left.start - right.start);
}

function cleanAssText(raw: string): string[] {
  return raw
    .replace(/\{[^}]*\}/gu, '')
    .replace(/\\N|\\n/gu, '\n')
    .replace(/\\h/gu, ' ')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
}

function splitAssDialoguePayload(payload: string, expectedColumns: number): string[] {
  const columns = payload.split(',');
  if (expectedColumns <= 1 || columns.length <= expectedColumns) {
    return columns.map(item => item.trim());
  }
  const head = columns.slice(0, expectedColumns - 1).map(item => item.trim());
  const text = columns.slice(expectedColumns - 1).join(',').trim();
  return [...head, text];
}

function parseAssSubtitle(raw: string): TimedTextCue[] {
  const normalized = normalizeSubtitleText(raw);
  if (!normalized || !/\[events\]/iu.test(normalized)) return [];

  const cues: TimedTextCue[] = [];
  let inEvents = false;
  let formatColumns: string[] = [];

  normalized.split('\n').forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    if (/^\[[^\]]+\]$/u.test(trimmed)) {
      inEvents = /^\[events\]$/iu.test(trimmed);
      return;
    }
    if (!inEvents) return;

    const formatMatch = /^Format\s*:\s*(.+)$/iu.exec(trimmed);
    if (formatMatch) {
      formatColumns = formatMatch[1]
        .split(',')
        .map(item => item.trim().toLowerCase());
      return;
    }

    const dialogueMatch = /^Dialogue\s*:\s*(.+)$/iu.exec(trimmed);
    if (!dialogueMatch) return;

    const expectedColumns = formatColumns.length || 10;
    const values = splitAssDialoguePayload(dialogueMatch[1], expectedColumns);
    const startIndex = formatColumns.indexOf('start');
    const endIndex = formatColumns.indexOf('end');
    const textIndex = formatColumns.indexOf('text');
    const start = parseSubtitleTimestamp(values[startIndex >= 0 ? startIndex : 1] || '');
    const end = parseSubtitleTimestamp(values[endIndex >= 0 ? endIndex : 2] || '');
    const lines = cleanAssText(values[textIndex >= 0 ? textIndex : expectedColumns - 1] || '');
    if (start === null || end === null || end <= start || lines.length === 0) return;

    cues.push({
      id: `subtitle-ass-${cues.length}-${start}-${end}`,
      start,
      end,
      lines,
    });
  });

  return cues.sort((left, right) => left.start - right.start);
}

function parseLrcSubtitle(raw: string): TimedTextCue[] {
  const normalized = normalizeSubtitleText(raw);
  if (!normalized) return [];

  const timedLines: Array<{ start: number; lines: string[] }> = [];
  normalized.split('\n').forEach((line) => {
    const matches = Array.from(line.matchAll(/\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]/gu));
    if (matches.length === 0) return;
    const text = line.replace(/\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]/gu, '').trim();
    if (!text) return;
    matches.forEach((match) => {
      const start = parseSubtitleTimestamp(match[1]);
      if (start === null) return;
      timedLines.push({ start, lines: [text] });
    });
  });

  return timedLines
    .sort((left, right) => left.start - right.start)
    .map((item, index, list) => ({
      id: `subtitle-lrc-${index}-${item.start}`,
      start: item.start,
      end: list[index + 1]?.start ?? item.start + 4,
      lines: item.lines,
    }))
    .filter(item => item.end > item.start);
}

function decodeXmlAttribute(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/giu, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/gu, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&amp;/gu, '&');
}

function extractQrcLyricContent(raw: string): string | null {
  const normalized = normalizeSubtitleText(raw);
  if (!normalized) return null;
  const lyricContentMatch = /<Lyric_\d+\b[^>]*\bLyricContent=(["'])([\s\S]*?)\1/iu.exec(normalized);
  if (lyricContentMatch) {
    return decodeXmlAttribute(lyricContentMatch[2]);
  }
  if (/^\[\d+,\d+\]/mu.test(normalized)) {
    return normalized;
  }
  return null;
}

function parseQrcLineSegments(payload: string, lineStart: number, lineEnd: number): TimedTextSegment[] {
  const matches = Array.from(payload.matchAll(/\((\d+),(\d+)\)/gu));
  if (matches.length === 0) {
    const text = payload.trim();
    return text ? [{ text, start: lineStart, end: lineEnd }] : [];
  }

  const rawSegments: TimedTextSegment[] = [];
  const markerPrecedesText = (matches[0].index ?? -1) === 0;

  if (markerPrecedesText) {
    matches.forEach((match, index) => {
      const markerEnd = (match.index ?? 0) + match[0].length;
      const nextMarkerStart = matches[index + 1]?.index ?? payload.length;
      const text = payload.slice(markerEnd, nextMarkerStart);
      if (!text) return;

      const start = Number(match[1]) / 1000;
      const duration = Number(match[2]) / 1000;
      rawSegments.push({
        text,
        start,
        end: duration > 0 ? start + duration : start,
      });
    });
  } else {
    let textStart = 0;
    matches.forEach((match) => {
      const markerStart = match.index ?? textStart;
      const text = payload.slice(textStart, markerStart);
      textStart = markerStart + match[0].length;
      if (!text) return;

      const start = Number(match[1]) / 1000;
      const duration = Number(match[2]) / 1000;
      rawSegments.push({
        text,
        start,
        end: duration > 0 ? start + duration : start,
      });
    });

    const trailingText = payload.slice(textStart);
    if (trailingText) {
      const previousEnd = rawSegments.at(-1)?.end ?? lineStart;
      rawSegments.push({
        text: trailingText,
        start: previousEnd,
        end: lineEnd,
      });
    }
  }

  return rawSegments
    .map((segment, index, list) => {
      if (segment.end > segment.start) return segment;
      const nextDifferentStart = list.slice(index + 1).find(item => item.start > segment.start)?.start;
      return {
        ...segment,
        end: Math.max(nextDifferentStart ?? lineEnd, segment.start + 0.08),
      };
    })
    .filter(segment => segment.text.length > 0 && segment.end > segment.start);
}

function parseQrcSubtitle(lyricContent: string): TimedTextCue[] {
  const cues: TimedTextCue[] = [];
  lyricContent.split(/\r?\n/u).forEach((line) => {
    const trimmed = line.trim();
    const lineMatch = /^\[(\d+),(\d+)\](.+)$/u.exec(trimmed);
    if (!lineMatch) return;

    const start = Number(lineMatch[1]) / 1000;
    const duration = Number(lineMatch[2]) / 1000;
    if (!Number.isFinite(start) || !Number.isFinite(duration) || duration <= 0) return;

    const end = start + duration;
    const segments = parseQrcLineSegments(lineMatch[3], start, end);
    const text = segments.map(segment => segment.text).join('').trim();
    if (!text) return;

    cues.push({
      id: `subtitle-qrc-${cues.length}-${start}-${end}`,
      start,
      end,
      lines: [text],
      segmentLines: [segments],
    });
  });

  return cues.sort((left, right) => left.start - right.start);
}

function parseCues(raw: string, qrcContent: string | null): TimedTextCue[] {
  const qrcCues = qrcContent ? parseQrcSubtitle(qrcContent) : [];
  if (qrcCues.length > 0) return qrcCues;

  const srtOrVttCues = parseSrtOrVttSubtitle(raw);
  if (srtOrVttCues.length > 0) return srtOrVttCues;

  const assCues = parseAssSubtitle(raw);
  if (assCues.length > 0) return assCues;

  return parseLrcSubtitle(raw);
}

export function parseTimedText(raw: string): TimedTextCue[] {
  return parseCues(raw, extractQrcLyricContent(raw));
}

export function parseTimedLyrics(raw: string) {
  const qrcContent = extractQrcLyricContent(raw);
  const metadata: LyricMetadata = {};
  const artists = new Set<string>();
  // Sticky matching limits tags to the header, before the first timed line.
  const headers = (qrcContent ?? raw).matchAll(/\s*\[([a-z]+)\s*[:：]([^\]\r\n]*)\]/giuy);
  for (const [, tag, text] of headers) {
    const value = text.trim();
    if (!value) continue;
    switch (tag.toLowerCase()) {
      case 'ar': artists.add(value); break;
      case 'ti': metadata.title ??= value; break;
      case 'al': metadata.album ??= value; break;
    }
  }
  if (artists.size) metadata.artist = [...artists].join(' / ');
  return {
    cues: parseCues(raw, qrcContent),
    metadata: metadata.artist || metadata.title || metadata.album ? metadata : undefined,
  };
}

export function findActiveTimedTextCue(
  cues: TimedTextCue[],
  currentTime: number,
): TimedTextCue | null {
  if (!Number.isFinite(currentTime) || currentTime < 0 || cues.length === 0) {
    return null;
  }

  let left = 0;
  let right = cues.length - 1;

  while (left <= right) {
    const middle = Math.floor((left + right) / 2);
    const cue = cues[middle];

    if (currentTime < cue.start) {
      right = middle - 1;
      continue;
    }

    if (currentTime > cue.end) {
      left = middle + 1;
      continue;
    }

    return cue;
  }

  return null;
}

export function resolveFocusedTimedTextCueIndex(
  cues: TimedTextCue[],
  currentTime: number,
): number {
  if (cues.length === 0) return -1;
  const activeIndex = cues.findIndex(cue => currentTime >= cue.start && currentTime <= cue.end);
  if (activeIndex >= 0) return activeIndex;

  for (let index = cues.length - 1; index >= 0; index -= 1) {
    if (currentTime >= cues[index].start) {
      return Math.min(index + 1, cues.length - 1);
    }
  }

  return 0;
}

export function resolveTimedTextCueSweepPercent(
  cue: TimedTextCue,
  lineIndex: number,
  currentTime: number,
): number {
  const segments = cue.segmentLines?.[lineIndex];
  if (!segments?.length) {
    return clampPercent(((currentTime - cue.start) / Math.max(cue.end - cue.start, 0.1)) * 100);
  }

  const totalUnits = segments.reduce((sum, segment) => sum + getTextUnitCount(segment.text), 0);
  let elapsedUnits = 0;

  for (const segment of segments) {
    const segmentUnits = getTextUnitCount(segment.text);
    if (currentTime >= segment.end) {
      elapsedUnits += segmentUnits;
      continue;
    }
    if (currentTime <= segment.start) {
      return clampPercent((elapsedUnits / totalUnits) * 100);
    }
    const ratio = (currentTime - segment.start) / Math.max(segment.end - segment.start, 0.08);
    return clampPercent(((elapsedUnits + segmentUnits * ratio) / totalUnits) * 100);
  }

  return 100;
}
