import styled from 'styled-components'

export const HlsWorkspace = styled.div`
  --hls-option-height: 28px;
  --hls-option-gap: 4px;
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;
  .hls-content {
    flex: 1 0 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    container-type: inline-size;
  }
  .hls-overview {
    display: grid;
    flex: none;
    gap: 8px;
  }
  .hls-divider {
    align-self: stretch;
    flex: none;
    margin: 0;
    border: 0;
    border-block-start: 1px solid var(--app-border);
  }
  .hls-basic, .hls-task {
    display: grid;
    gap: 8px;
    min-width: 0;
  }
  .hls-settings, .hls-task-body {
    display: grid;
    gap: 6px;
    min-width: 0;
    padding: 8px 12px;
    background: var(--app-hover-bg);
    border-radius: var(--app-radius-medium);
  }
  h3, h4, p, dl, dd { margin: 0; }
  .hls-source {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 16px;
  }
  .hls-source-info { min-width: 0; }
  .hls-source-title { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
  .hls-meta, .hls-actions, .hls-track-fields { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-width: 0; }
  .hls-meta { margin-top: 2px; color: var(--app-text-secondary); font-size: 12px; font-variant-numeric: tabular-nums; }
  .hls-meta span { max-width: 100%; overflow-wrap: anywhere; }
  .hls-meta span + span::before { content: '·'; margin-inline-end: 9px; color: var(--app-text-muted); }
  .hls-track-fields { max-width: 100%; gap: 6px 12px; }
  .hls-track-field {
    min-width: 0;
    max-width: 100%;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    gap: 6px;
  }
  .hls-track-field > span { color: var(--app-text-secondary); font-size: 12px; }
  .hls-track-field .semi-select { width: clamp(13rem, 25cqi, 17rem); max-width: 100%; height: 28px; }
  .hls-track-field .semi-select-selection { font-size: 13px; }
  @container (max-width: 32rem) {
    .hls-track-fields, .hls-track-field { width: 100%; }
    .hls-track-field { grid-template-columns: minmax(4em, max-content) minmax(0, 1fr); }
    .hls-track-field .semi-select { width: 100%; }
  }
  .hls-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(182px, 100%), 1fr)); gap: var(--hls-option-gap) 12px; }
  .hls-field { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; min-width: 0; }
  .hls-field > span:first-child { color: var(--app-text-secondary); font-size: 12px; }
  .hls-field .semi-input-number { width: 100%; }
  .hls-field :is(.semi-input-number, .semi-input-wrapper) { border-radius: var(--app-radius-medium); }
  .hls-field :is(.semi-input-number, .semi-input-wrapper, .semi-input-number-suffix-btns) { height: var(--hls-option-height); }
  .hls-field .semi-input { height: 100%; }
  .hls-actions { gap: 6px; }
  .hls-actions button { max-width: 100%; height: auto; min-height: 30px; white-space: normal; }
  .hls-actions .semi-button-content { white-space: normal; overflow-wrap: anywhere; }
  .hls-download-actions { flex: none; }
  .hls-title-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 5px 12px; }
  .hls-fragment-progress {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12px;
    color: var(--app-text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .hls-progress { display: block; accent-color: var(--app-accent); width: 100%; min-width: 0; appearance: none; height: 5px; }
  .hls-fragment-progress .hls-progress { flex: 1; }
  .hls-task-body .hls-meta { margin: 0; }
  .hls-task-body :is(.hls-meta, .hls-properties, .hls-actions, .hls-log):empty { display: none; }
  .hls-progress::-webkit-progress-bar { background: var(--app-border); border-radius: 3px; }
  .hls-progress::-webkit-progress-value { background: var(--app-accent); border-radius: 3px; }
  .hls-status { font-size: 12px; color: var(--app-text-secondary); }
  .hls-error { color: var(--app-danger-text); }
  .hls-note { color: var(--app-text-secondary); font-size: 12px; }
  .hls-error, .hls-note, .hls-log li { overflow-wrap: anywhere; }
  .hls-overview summary .disclosure-glyph {
    order: 1;
    margin-inline: 6px 0;
  }
  .hls-execution-details .hls-meta:empty { display: none; }
  .hls-advanced-body {
    display: grid;
    grid-template-columns: fit-content(36%) minmax(0, 1fr);
    gap: var(--hls-option-gap) 12px;
    padding-block: 6px 2px;
  }
  .hls-advanced-body > .hls-fields { grid-column: 1 / -1; }
  .hls-advanced-body > label {
    align-self: start;
    display: flex;
    align-items: center;
    min-height: var(--hls-option-height);
    font-size: 12px;
    color: var(--app-text-secondary);
  }
  .hls-key-field { display: grid; align-content: start; min-width: 0; gap: var(--hls-option-gap); }
  .hls-key-controls { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .hls-key-input { position: relative; flex: 1; min-width: 0; }
  .hls-advanced-body > input, .hls-key-input input { height: var(--hls-option-height); }
  .hls-key-input input { display: block; width: 100%; }
  .hls-key-input:has(.hls-key-clear) input { padding-inline-end: var(--hls-option-height); }
  .hls-key-clear {
    position: absolute;
    inset-block: 1px;
    inset-inline-end: 1px;
    width: calc(var(--hls-option-height) - 2px);
    min-height: 0;
    padding: 0;
  }
  .hls-key-verify { flex: none; height: var(--hls-option-height); padding: 0 10px; font-size: 12px; }
  .hls-log, .hls-properties { font-size: 12px; color: var(--app-text-secondary); }
  .hls-log { margin: var(--hls-option-gap) 0 0; padding: 0; list-style: none; }
  .hls-log li { min-height: var(--hls-option-height); align-content: center; }
  .hls-log time { font-variant-numeric: tabular-nums; margin-inline-end: 8px; color: var(--app-text-muted); }
  .hls-properties { margin-top: 6px; display: grid; grid-template-columns: fit-content(40%) minmax(0,1fr); gap: var(--hls-option-gap) 12px; }
  .hls-advanced-body > .hls-properties {
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    margin: 0;
  }
  .hls-properties > :is(dt, dd) {
    min-height: var(--hls-option-height);
    align-content: center;
  }
  .hls-properties dd { overflow-wrap: anywhere; color: var(--app-text); }
`
