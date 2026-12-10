import { forwardRef, type CSSProperties, type InputHTMLAttributes } from 'react';
import styled, { css } from 'styled-components';

const SliderFrame = styled.span`
  display: grid;
  grid-template: 'slider' minmax(0, 1fr) / minmax(0, 1fr);
  inline-size: 100%;
  min-inline-size: 0;
  block-size: 24px;

  &[data-orientation='vertical'] {
    writing-mode: vertical-lr;
    direction: rtl;
    inline-size: 112px;
  }

  &:has(input:disabled) { opacity: 0.5; }
`;

const PaintedTrack = styled.span`
  grid-area: slider;
  align-self: center;
  block-size: 4px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--adjustment-track, var(--app-border-strong));
  pointer-events: none;

  &::before {
    content: '';
    display: block;
    inline-size: var(--range-progress);
    block-size: 100%;
    border-radius: inherit;
    background: var(--adjustment-fill, var(--app-accent));
  }
`;

const nativeTrack = css`
  appearance: none;
  block-size: 4px;
  border: 0;
  outline: 0;
  box-shadow: none;
  border-radius: 999px;
  background: transparent;
`;

const thumb = css`
  appearance: none;
  inline-size: 16px;
  block-size: 9px;
  border: 0;
  outline: 0;
  box-shadow: none;
  border-radius: 999px;
  background: var(--adjustment-fill, var(--app-accent));
  opacity: var(--range-thumb-opacity);
  transition: opacity 140ms ease;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

const SliderInput = styled.input`
  grid-area: slider;
  --range-thumb-opacity: 0;
  appearance: none;
  display: block;
  box-sizing: border-box;
  inline-size: 100%;
  min-inline-size: 0;
  block-size: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;

  &[aria-orientation='vertical'] {
    writing-mode: vertical-lr;
    direction: rtl;
  }

  &::-webkit-slider-runnable-track { ${nativeTrack} }
  &::-moz-range-track { ${nativeTrack} }
  &::-moz-range-progress { ${nativeTrack} }
  &::-webkit-slider-thumb {
    ${thumb}
    margin-block-start: -2.5px;
  }
  &::-moz-range-thumb { ${thumb} }

  @media (hover: hover) {
    &:enabled:hover { --range-thumb-opacity: 1; }
  }
  &:enabled:active, &:focus-visible { --range-thumb-opacity: 1; }
  &:focus-visible {
    outline: 2px solid var(--app-focus-border, var(--app-accent));
    outline-offset: 1px;
    border-radius: var(--app-radius-small);
  }
  &:disabled {
    cursor: default;
  }
`;

interface AdjustmentSliderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'min' | 'max' | 'value' | 'defaultValue'> {
  min: number;
  max: number;
  value: number;
  orientation?: 'horizontal' | 'vertical';
}

export const AdjustmentSlider = forwardRef<HTMLInputElement, AdjustmentSliderProps>(function AdjustmentSlider(
  { min, max, value, orientation = 'horizontal', style, ...props }, ref,
) {
  const progress = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
  return (
    <SliderFrame data-orientation={orientation} style={{ ...style, '--range-progress': `${progress * 100}%` } as CSSProperties}>
      <PaintedTrack aria-hidden="true" />
      <SliderInput {...props} ref={ref} type="range" min={min} max={max} value={value} aria-orientation={orientation} />
    </SliderFrame>
  );
});
