import { format as formatExcel } from 'ssf';

export interface SheetStyle {
  format?: string | number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  background?: string;
  align?: 'left' | 'center' | 'right';
  wrap?: boolean;
}

const MAX_STYLES = 65_536;
const MAX_FORMAT_LENGTH = 255;
type Attributes = Record<string, string>;

function color({ rgb, theme, indexed }: Attributes) {
  // Workbook colors can be six-digit RGB or eight-digit ARGB. Never pass raw CSS.
  if (rgb && /^(?:[a-f\d]{2})?[a-f\d]{6}$/i.test(rgb)) return '#' + rgb.slice(-6).toLowerCase();
  if (theme === '0' || indexed === '1' || indexed === '9') return '#ffffff';
  if (indexed === '0' || indexed === '8') return '#000000';
}

function contrastText(background: string) {
  const [r, g, b] = [1, 3, 5].map(offset => {
    const channel = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

const enabled = (value?: string) => value !== '0' && value !== 'false';

/** Only cellXfs indexes refer to cell styles. Ignore named and conditional styles. */
export function styleReader() {
  const formats = new Map<number, string>();
  const fonts: SheetStyle[] = [];
  const fills: SheetStyle[] = [];
  const styles: SheetStyle[] = [];
  const stack: string[] = [];
  let solid = false;
  let alignment = false;

  function open(tag: string, attrs: Attributes) {
    const parent = stack.at(-1);
    const section = stack[1];
    stack.push(tag);
    if (parent === 'numFmts' && tag === 'numFmt') {
      const id = Number(attrs.numFmtId);
      if (Number.isInteger(id) && id >= 0 && attrs.formatCode?.length <= MAX_FORMAT_LENGTH) {
        formats.set(id, attrs.formatCode);
      }
    } else if (section === 'fonts') {
      if (parent === 'fonts' && tag === 'font') fonts.push({});
      const font = fonts.at(-1);
      if (font && parent === 'font') {
        if (tag === 'b') font.bold = enabled(attrs.val);
        if (tag === 'i') font.italic = enabled(attrs.val);
        if (tag === 'color') font.color = color(attrs);
      }
    } else if (section === 'fills') {
      if (parent === 'fills' && tag === 'fill') fills.push({});
      if (tag === 'patternFill') solid = attrs.patternType === 'solid';
      const fill = fills.at(-1);
      if (fill && solid && parent === 'patternFill' && tag === 'fgColor') fill.background = color(attrs);
    } else if (section === 'cellXfs') {
      if (parent === 'cellXfs' && tag === 'xf') {
        const style: SheetStyle = {};
        if (enabled(attrs.applyFont)) Object.assign(style, fonts[Number(attrs.fontId ?? 0)]);
        if (enabled(attrs.applyFill)) Object.assign(style, fills[Number(attrs.fillId ?? 0)]);
        if (style.background && !style.color) style.color = contrastText(style.background);
        const id = Number(attrs.numFmtId);
        if (enabled(attrs.applyNumberFormat) && Number.isInteger(id) && id > 0) style.format = formats.get(id) ?? id;
        alignment = enabled(attrs.applyAlignment);
        styles.push(style);
      }
      const style = styles.at(-1);
      if (style && alignment && parent === 'xf' && tag === 'alignment') {
        const align = attrs.horizontal;
        if (align === 'left' || align === 'center' || align === 'right') style.align = align;
        if (attrs.wrapText === '1' || attrs.wrapText === 'true') style.wrap = true;
      }
    }
    if (Math.max(formats.size, fonts.length, fills.length, styles.length) > MAX_STYLES) {
      throw new RangeError('Too many workbook styles');
    }
  }

  function close(tag: string) {
    stack.pop();
    if (tag === 'patternFill') solid = false;
    if (tag === 'xf') alignment = false;
  }

  return { styles, open, close };
}

export function formatNumber(value: number, format: string | number | undefined, date1904: boolean): string {
  const raw = String(value);
  if (!format || !Number.isFinite(value)) return raw;
  if (typeof format === 'string' && (format.length > MAX_FORMAT_LENGTH || /[0#?]{33}/.test(format))) return raw;
  try {
    return formatExcel(format, value, { date1904 });
  } catch {
    return raw;
  }
}
