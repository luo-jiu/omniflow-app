import React, { useEffect, useRef } from 'react';
import { useViewerLayoutWindow } from '@/contexts/viewer-input.context';
import { globalAudioPlayer } from '@/features/file-viewer/services/global-audio-player';
import { AudioSpectrumVisualizerWrapper } from './style';
import type { SpectrumColors } from './audio-spectrum-cover-color';
import {
  clearUnusedSpectrumHeights,
  resolveMirroredSpectrumBar,
  resolveSpectrumOpacity,
  resolveSpectrumWaveHeight,
} from './audio-spectrum-mirror';
import { resolveSpectrumBarHeightRatio } from './audio-spectrum-level';
import { createSpectrumMeter, drawSpectrumMeter, METER_INTERVAL_MS } from './audio-spectrum-meter';

interface AudioSpectrumVisualizerProps {
  colors: SpectrumColors;
  enabled: boolean;
  isPlaying: boolean;
  shape?: 'bars' | 'ring' | 'meter';
  meterRef?: React.RefObject<SVGSVGElement>;
  url: string;
}

const MAX_BAR_COUNT = 140;
const RING_BANDS = 60;
// One FFT sweep per semicircle. Offset by half a tick for symmetry at both seams.
const RING_TICKS = Array.from({ length: RING_BANDS * 2 }, (_, index) => {
  const angle = (index + 0.5) * Math.PI / RING_BANDS;
  return {
    band: Math.min(index, RING_BANDS * 2 - 1 - index),
    x: Math.sin(angle),
    y: -Math.cos(angle),
  };
});

function drawRing(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  heights: Float32Array,
  color: string,
) {
  const size = Math.min(width, height);
  const thickness = size * 0.0065;
  // The canvas spans 116% of the record. Keep both rounded caps outside its rim.
  const start = size * 0.445 + thickness / 2;
  const range = size * 0.025 - thickness;
  const peak = resolveSpectrumBarHeightRatio(1) * height;
  context.save();
  context.translate(width / 2, height / 2);
  context.strokeStyle = color;
  context.globalAlpha = 0.76;
  context.lineCap = 'round';
  context.lineWidth = thickness;
  context.beginPath();
  for (const { band, x, y } of RING_TICKS) {
    // A sub-pixel line with round caps leaves a static dot when the band is silent.
    const end = start + range * Math.min(1, Math.max(0.01, heights[band] / peak));
    context.moveTo(start * x, start * y);
    context.lineTo(end * x, end * y);
  }
  context.stroke();
  context.restore();
}

function readSmoothedLiveLevel(levels: Float32Array, index: number, count: number): number {
  const at = (offset: number) => levels[Math.min(Math.max(index + offset, 0), count - 1)] || 0;
  return at(-2) * 0.08 + at(-1) * 0.2 + at(0) * 0.44 + at(1) * 0.2 + at(2) * 0.08;
}

function drawBar(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
) {
  const radius = Math.min(width / 2, 0.8, height / 2);
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
  context.fill();
}

export const AudioSpectrumVisualizer: React.FC<AudioSpectrumVisualizerProps> = ({
  colors,
  enabled,
  isPlaying,
  meterRef,
  shape = 'bars',
  url,
}) => {
  const host = useViewerLayoutWindow();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isPlayingRef = useRef(isPlaying);
  const displayedHeightsRef = useRef(new Float32Array(MAX_BAR_COUNT * 0.8));
  const liveLevelsRef = useRef(new Float32Array(MAX_BAR_COUNT * 0.8));
  isPlayingRef.current = isPlaying;

  useEffect(() => {
    displayedHeightsRef.current.fill(0);
  }, [shape, url]);

  useEffect(() => {
    const meterState = createSpectrumMeter();
    let lastSample = host.performance.now() - METER_INTERVAL_MS;
    const sample = (count: number) => {
      const now = host.performance.now();
      const meter = now - lastSample >= METER_INTERVAL_MS - 0.5 ? meterRef?.current : null;
      if (!meter && !count) return false;
      const live = isPlayingRef.current && globalAudioPlayer.getState().src === url
        && globalAudioPlayer.readSpectrumLevels(liveLevelsRef.current, count, meter ? meterState.bands : undefined);
      if (meter) {
        drawSpectrumMeter(meter, meterState, live, now - lastSample);
        lastSample = now;
      }
      return live;
    };

    // Lyrics mode has no canvas. Only sample while the sidebar meter is visible.
    if (shape === 'meter') {
      if (!enabled || !isPlaying || !meterRef) return;
      let frame: number;
      const tick = () => {
        sample(0);
        frame = host.requestAnimationFrame(tick);
      };
      tick();
      return () => host.cancelAnimationFrame(frame);
    }

    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    const displayedHeights = displayedHeightsRef.current;
    let canvasCssWidth = Math.max(canvas.clientWidth, 1);
    let canvasCssHeight = Math.max(canvas.clientHeight, 1);
    let frameId: number | null = null;
    const resizeObserver = new host.ResizeObserver(([entry]) => {
      if (!entry) return;
      canvasCssWidth = Math.max(entry.contentRect.width, 1);
      canvasCssHeight = Math.max(entry.contentRect.height, 1);
      if (shape === 'ring' && frameId === null) render();
    });

    const render = () => {
      frameId = null;
      const pixelRatio = Math.min(host.devicePixelRatio || 1, 2);
      const width = Math.max(Math.floor(canvasCssWidth * pixelRatio), 1);
      const height = Math.max(Math.floor(canvasCssHeight * pixelRatio), 1);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      context.clearRect(0, 0, width, height);
      if (!enabled) {
        displayedHeights.fill(0);
        if (shape === 'ring') drawRing(context, width, height, displayedHeights, colors.primary);
        return;
      }

      const availableBarCount = Math.min(
        MAX_BAR_COUNT,
        Math.max(40, Math.floor(canvasCssWidth / 7)),
      );
      const barCount = availableBarCount - (availableBarCount % 5);
      const sourceBarCount = shape === 'ring' ? RING_BANDS : (barCount * 4) / 5;
      clearUnusedSpectrumHeights(displayedHeights, sourceBarCount);
      const minimumHeight = 1.5 * pixelRatio;
      let hasVisibleBar = false;
      const hasLiveSpectrum = sample(sourceBarCount);

      for (let sourceIndex = 0; sourceIndex < sourceBarCount; sourceIndex += 1) {
        const level = isPlayingRef.current && hasLiveSpectrum
          ? readSmoothedLiveLevel(liveLevelsRef.current, sourceIndex, sourceBarCount)
          : 0;
        const targetHeightRatio = resolveSpectrumBarHeightRatio(level);
        const target = targetHeightRatio > 0
          ? Math.max(minimumHeight, targetHeightRatio * height)
          : 0;
        const previous = displayedHeights[sourceIndex];
        const smoothing = target > previous ? 0.48 : 0.16;
        let displayedHeight = previous + (target - previous) * smoothing;
        if (target === 0 && displayedHeight < pixelRatio) {
          displayedHeight = 0;
        }
        displayedHeights[sourceIndex] = displayedHeight;
        hasVisibleBar ||= displayedHeight > 0;
      }

      if (isPlayingRef.current || hasVisibleBar) {
        frameId = host.requestAnimationFrame(render);
      }
      if (shape === 'ring') {
        drawRing(context, width, height, displayedHeights, colors.primary);
        return;
      }

      const gap = Math.round(Math.max(
        2 * pixelRatio,
        Math.min(4 * pixelRatio, width / barCount / 2),
      ));
      const barWidth = Math.max(
        Math.floor((width - gap * (barCount - 1)) / barCount),
        Math.round(pixelRatio),
      );
      const spectrumWidth = barWidth * barCount + gap * (barCount - 1);
      const spectrumStartX = Math.floor((width - spectrumWidth) / 2);
      context.globalCompositeOperation = 'source-over';
      for (let sourceIndex = 0; sourceIndex < sourceBarCount; sourceIndex += 1) {
        const mirroredBar = resolveMirroredSpectrumBar(sourceIndex, sourceBarCount, barCount);
        const position = mirroredBar.mirroredIndex / Math.max(barCount - 1, 1);
        const pixelHeight = Math.round(
          displayedHeights[sourceIndex] * resolveSpectrumWaveHeight(mirroredBar.bandRatio),
        );
        if (pixelHeight < 1) continue;
        const x = spectrumStartX + mirroredBar.mirroredIndex * (barWidth + gap);
        context.fillStyle = colors.mirrored;
        context.globalAlpha = resolveSpectrumOpacity(position);
        drawBar(context, x, height - pixelHeight, barWidth, pixelHeight);
      }

      for (let sourceIndex = 0; sourceIndex < sourceBarCount; sourceIndex += 1) {
        const mirroredBar = resolveMirroredSpectrumBar(sourceIndex, sourceBarCount, barCount);
        const position = mirroredBar.primaryIndex / Math.max(barCount - 1, 1);
        const pixelHeight = Math.round(
          displayedHeights[sourceIndex] * resolveSpectrumWaveHeight(mirroredBar.bandRatio),
        );
        if (pixelHeight < 1) continue;
        const x = spectrumStartX + mirroredBar.primaryIndex * (barWidth + gap);
        context.fillStyle = colors.primary;
        context.globalAlpha = resolveSpectrumOpacity(position);
        drawBar(context, x, height - pixelHeight, barWidth, pixelHeight);
      }

      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';
    };

    render();
    resizeObserver.observe(canvas);
    return () => {
      resizeObserver.disconnect();
      if (frameId !== null) host.cancelAnimationFrame(frameId);
    };
  }, [colors, enabled, host, isPlaying, meterRef, shape, url]);

  if (shape === 'meter') return null;
  return (
    <AudioSpectrumVisualizerWrapper data-shape={shape} data-playing={enabled && isPlaying ? 'true' : 'false'}>
      <canvas ref={canvasRef} role="img" aria-label="实时音频频谱" />
    </AudioSpectrumVisualizerWrapper>
  );
};
