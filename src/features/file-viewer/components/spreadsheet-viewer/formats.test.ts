import { SaxesParser } from 'saxes';
import { expect, it } from 'vitest';
import { formatNumber, styleReader } from './formats';

function readStyles(body: string) {
  const reader = styleReader();
  const parser = new SaxesParser();
  parser.on('opentag', tag => reader.open(tag.name, tag.attributes));
  parser.on('closetag', tag => reader.close(tag.name));
  parser.write(`<styleSheet>${body}</styleSheet>`).close();
  return reader.styles;
}

it('resolves cell style indexes without mixing in named or conditional formatting', () => {
  const styles = readStyles(`
    <numFmts><numFmt numFmtId="164" formatCode="#,##0.00&quot;kg&quot;"/></numFmts>
    <fonts><font/><font><b/><i val="1"/><color rgb="FFd7ECFF"/></font></fonts>
    <fills><fill/><fill><patternFill patternType="solid"><fgColor rgb="113344"/></patternFill></fill></fills>
    <cellStyleXfs><xf fontId="1"/></cellStyleXfs>
    <cellXfs>
      <xf/>
      <xf fontId="1" fillId="1" numFmtId="164"><alignment horizontal="right" wrapText="true"/></xf>
      <xf numFmtId="10"/>
      <xf fontId="1" fillId="1" numFmtId="164" applyFont="0" applyFill="false"
          applyNumberFormat="0" applyAlignment="0"><alignment horizontal="center"/></xf>
    </cellXfs>
    <dxfs><dxf><numFmt numFmtId="164" formatCode="0.0%"/><font><b/></font></dxf></dxfs>
  `);
  expect(styles).toEqual([{}, {
    bold: true, italic: true, color: '#d7ecff', background: '#113344',
    format: '#,##0.00"kg"', align: 'right', wrap: true,
  }, { format: 10 }, {}]);
  expect(formatNumber(1234.5, styles[1].format, false)).toBe('1,234.50kg');
});

it('only accepts safe colors and chooses readable default text on solid fills', () => {
  const styles = readStyles(`
    <fonts><font><color rgb="red!important"/></font></fonts>
    <fills>
      <fill><patternFill patternType="solid"><fgColor rgb="url(example)"/></patternFill></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="00002244"/></patternFill></fill>
      <fill><patternFill patternType="solid"><fgColor rgb="FEFFEF"/></patternFill></fill>
      <fill><patternFill patternType="none"><fgColor rgb="ABC123"/></patternFill></fill>
    </fills>
    <cellXfs><xf><alignment horizontal="inherit"/></xf><xf fillId="1"/><xf fillId="2"/><xf fillId="3"/></cellXfs>
  `);
  expect(styles).toEqual([{}, { background: '#002244', color: '#ffffff' },
    { background: '#feffef', color: '#000000' }, {}]);
});

it('formats built-in and custom percentages, padded identifiers, dates and durations', () => {
  expect(formatNumber(0.125, 10, false)).toBe('12.50%');
  expect(formatNumber(-0.37, '0.00%;[Red](0.00%)', false)).toBe('(37.00%)');
  expect(formatNumber(8, '00000', false)).toBe('00008');
  expect(formatNumber(45292.5, 'yyyy-mm-dd hh:mm', false)).toBe('2024-01-01 12:00');
  expect(formatNumber(0, 'yyyy-mm-dd', true)).toBe('1904-01-01');
  expect(formatNumber(1.25, '[h]:mm:ss', false)).toBe('30:00:00');
});

it('falls back to the raw number for invalid and overly complex workbook formats', () => {
  for (const code of [undefined, '0"unclosed', '0;0;0;0;0', '0'.repeat(40), '"'.repeat(256)]) {
    expect(formatNumber(12.5, code, false)).toBe('12.5');
  }
  expect(() => readStyles('<cellXfs>' + '<xf/>'.repeat(65_537) + '</cellXfs>')).toThrow(RangeError);
});
