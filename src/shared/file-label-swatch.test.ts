import { describe, expect, it } from 'vitest';
import { FILE_LABEL_PRESETS } from './file-label-presets';
import { getFileLabelSwatchColors } from './file-label-swatch';

describe('file label swatches', () => {
  it('shows previously saved preset defaults in the same colors as the shortcut menu', () => {
    for (const preset of FILE_LABEL_PRESETS) {
      const expected = { fill: preset.color, outline: preset.outline.toLowerCase() };
      expect(getFileLabelSwatchColors(preset.color)).toEqual(expected);
      expect(getFileLabelSwatchColors(preset.previousColor.toLowerCase(), preset.presetKey)).toEqual(expected);
    }
  });

  it('keeps user colors, including custom labels in a previous preset shade', () => {
    const red = FILE_LABEL_PRESETS[0];
    expect(getFileLabelSwatchColors(red.previousColor).fill).toBe(red.previousColor);
    expect(getFileLabelSwatchColors('#55773388', red.presetKey)).toEqual({ fill: '#55773388', outline: '#46622a88' });
  });
});
