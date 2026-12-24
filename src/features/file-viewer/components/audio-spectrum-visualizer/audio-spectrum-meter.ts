import { METER_BANDS } from '../../services/global-audio-spectrum-analyser';

export const METER_INTERVAL_MS = 50;

export function createSpectrumMeter() {
  return {
    bands: new Float32Array(METER_BANDS),
    averages: new Float32Array(METER_BANDS),
    heights: new Float32Array(METER_BANDS),
  };
}

/** Smooth in elapsed time so 60 Hz and 120 Hz displays respond to the same beat. */
export function drawSpectrumMeter(
  meter: SVGSVGElement,
  { bands, averages, heights }: ReturnType<typeof createSpectrumMeter>,
  live: boolean,
  elapsedMs: number,
) {
  const rise = 1 - Math.exp(-elapsedMs / 45);
  const fall = 1 - Math.exp(-elapsedMs / 100);
  const adapt = 1 - Math.exp(-elapsedMs / 500);
  for (let index = 0; index < METER_BANDS; index += 1) {
    // Emphasize changes relative to each band's own recent energy. A sustained
    // bass note should neither pin its bar nor drown out a quieter treble attack.
    const energy = live ? bands[index] : 0;
    const average = averages[index] || energy;
    const change = energy - average;
    averages[index] = live ? average + change * adapt : 0;
    const target = Math.min(1, Math.max(0, energy ** 1.45 + 2 * change));
    const previous = heights[index];
    const level = previous + (target - previous) * (target > previous ? rise : fall);
    heights[index] = level;
    const bar = meter.children[index] as SVGRectElement;
    // Half-pixel targets suppress small fluctuations. CSS interpolates between samples.
    const height = `${2 + Math.round(level * 18) / 2}px`;
    if (bar.style.getPropertyValue('--bar-height') !== height) {
      bar.style.setProperty('--bar-height', height);
    }
  }
}
