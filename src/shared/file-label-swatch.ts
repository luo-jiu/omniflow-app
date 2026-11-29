import { FILE_LABEL_PRESETS, type FileLabelPresetKey } from './file-label-presets';

export const FILE_LABEL_SWATCH_SIZE = 12;

const HEX_SWATCH_COLOR = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;
const NEUTRAL_SWATCH_COLOR = '#8C939D';
const OUTLINE_BRIGHTNESS = 0.82;

export function getFileLabelSwatchColors(value: string | null | undefined, presetKey?: FileLabelPresetKey | null) {
  const color = value?.trim() ?? '';
  const hex = color.toUpperCase();
  const preset = FILE_LABEL_PRESETS.find(entry => entry.color === hex
    || (entry.presetKey === presetKey && entry.previousColor === hex));
  if (preset) return { fill: preset.color, outline: preset.outline.toLowerCase() };

  const fill = HEX_SWATCH_COLOR.test(color) ? color : NEUTRAL_SWATCH_COLOR;
  const darkenedChannels = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(fill.slice(offset, offset + 2), 16);
    const darkened = Math.round(channel * OUTLINE_BRIGHTNESS);
    return darkened.toString(16).padStart(2, '0');
  });

  return { fill, outline: `#${darkenedChannels.join('')}${fill.slice(7)}` };
}
