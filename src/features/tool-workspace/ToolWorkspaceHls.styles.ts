import styled from 'styled-components'
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles'

export const HlsWorkspace = styled.div`
  display: grid;
  gap: 12px;
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;
  .hls-section {
    min-width: 0;
    padding: 14px 16px;
    border: 1px solid var(--app-border);
    border-radius: var(--app-radius-medium);
    background: var(--app-bg-elevated);
  }
  h3, p, dl, dd { margin: 0; }
  h3 { font-size: 14px; font-weight: 650; }
  .hls-source-title { font-size: 16px; overflow-wrap: anywhere; }
  .hls-meta, .hls-fields, .hls-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; min-width: 0; }
  .hls-meta { margin-top: 4px; color: var(--app-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
  .hls-meta span { max-width: 100%; overflow-wrap: anywhere; }
  .hls-meta span + span::before { content: '·'; margin-inline-end: 9px; color: var(--app-text-muted); }
  .hls-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(182px, 100%), 1fr)); align-items: start; margin-top: 14px; }
  .hls-field { display: grid; gap: 5px; min-width: 0; }
  .hls-field > span:first-child { color: var(--app-text-secondary); font-size: 12px; }
  .hls-field .semi-input-number { width: 100%; }
  .hls-actions { gap: 6px; }
  .hls-actions button { max-width: 100%; height: auto; min-height: 30px; white-space: normal; }
  .hls-actions .semi-button-content { white-space: normal; overflow-wrap: anywhere; }
  .hls-destination { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
  .hls-target { flex: 1 1 min(400px, 100%); min-width: 0; margin: 0; padding: 0; border: 0; }
  .hls-target > section { background: transparent; border: 0; padding: 0; }
  .hls-title-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 5px 12px; }
  .hls-progress { display: block; accent-color: var(--app-accent); width: 100%; appearance: none; height: 5px; margin-top: 9px; }
  .hls-progress::-webkit-progress-bar { background: var(--app-border); border-radius: 3px; }
  .hls-progress::-webkit-progress-value { background: var(--app-accent); border-radius: 3px; }
  .hls-status { font-size: 12px; color: var(--app-text-secondary); }
  .hls-error { color: var(--app-danger-text); }
  .hls-note { color: var(--app-text-secondary); font-size: 12px; }
  .hls-error, .hls-note, .hls-log li { overflow-wrap: anywhere; }
  .hls-task > :is(p, div.hls-actions), .hls-task > details { margin-top: 9px; }
  summary { cursor: pointer; font-weight: 600; ${focusVisibleStyles} }
  .hls-advanced[open] > summary { padding-bottom: 10px; }
  .hls-advanced-body { display: grid; gap: 14px; }
  .hls-advanced-body .hls-fields { margin-top: 0; }
  .hls-stacked { display: grid; min-width: 0; gap: 6px; }
  .hls-check { display: flex; align-items: center; gap: 7px; }
  .hls-check input { accent-color: var(--app-accent); }
  .hls-log, .hls-properties { font-size: 12px; color: var(--app-text-secondary); }
  .hls-log { margin: 6px 0 0; padding: 0; list-style: none; }
  .hls-log li { margin-top: 4px; }
  .hls-log time { font-variant-numeric: tabular-nums; margin-inline-end: 8px; color: var(--app-text-muted); }
  .hls-properties { margin-top: 8px; display: grid; grid-template-columns: fit-content(40%) minmax(0,1fr); gap: 4px 12px; }
  .hls-properties dd { overflow-wrap: anywhere; color: var(--app-text); }
`
