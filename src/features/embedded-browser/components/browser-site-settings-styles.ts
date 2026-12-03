import styled, { css } from 'styled-components'
import { stripedListRowStyles, stripedListStyles } from '@/components/ui/striped-list-styles'

const truncate = css`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`

export const BrowserSiteSettings = styled.div`
  ${stripedListStyles}
  --striped-list-row-height: 36px;
  container: browser-site-settings / inline-size;
  width: 100%;
  min-width: 0;
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;

  button { font: inherit; }
  button:enabled { cursor: pointer; }
  button:disabled { color: var(--app-text-muted); cursor: default; }
  button:focus-visible {
    outline: 2px solid var(--app-accent);
    outline-offset: -2px;
  }
  .site-header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(140px, 220px) auto;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
  }
  .site-heading, .site-heading-text {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .site-heading-text { flex-wrap: wrap; gap: 2px 8px; }
  .site-heading h1 { margin: 0; font-size: 21px; font-weight: 650; line-height: 1.25; }
  .site-total, .site-domain-count, .site-empty {
    color: var(--app-text-secondary);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .site-total, .site-domain-count { white-space: nowrap; }
  .site-back, .site-delete, .site-clear, .site-link {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--app-radius-small);
    background: transparent;
    color: var(--app-text-secondary);
  }
  .site-back, .site-delete { width: 30px; height: 30px; padding: 0; flex: none; }
  .site-back:hover, .site-link:enabled:hover { background: var(--semi-color-fill-0); }
  .site-search { min-width: 0; }
  .site-search .semi-input-wrapper {
    height: 30px;
    border-radius: var(--app-radius-small);
  }
  .site-search .semi-input-prefix {
    margin-inline: 8px 6px;
    color: var(--app-text-secondary);
  }
  .site-search input { font-size: 13px; }
  .site-clear, .site-link { min-height: 28px; padding: 3px 8px; font-size: 12px; line-height: 1.35; }
  .site-clear { color: var(--semi-color-danger); }
  .site-clear:enabled:hover, .site-delete:enabled:hover { background: var(--semi-color-danger-light-default); color: var(--semi-color-danger); }
  .site-link { color: var(--app-accent); }
  .site-empty { padding: 32px 10px; text-align: center; }

  .site-domain {
    ${stripedListRowStyles}
    display: flex;
    height: auto;
    align-items: center;
    padding-inline-end: 6px;
    background-color: var(--site-group-bg, transparent);
  }
  .site-group:nth-child(even) { --site-group-bg: var(--striped-list-stripe); }
  .site-domain-toggle {
    min-width: 0;
    flex: 1;
    display: grid;
    grid-template-columns: 16px minmax(0, 1fr) auto;
    align-items: center;
    gap: 8px;
    padding: 0 8px;
    min-height: var(--striped-list-row-height);
    border: 0;
    border-radius: var(--app-radius-medium);
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .site-domain-name { ${truncate} font-weight: 600; font-size: 14px; }
  .site-chevron { display: inline-flex; align-items: center; color: var(--app-text-secondary); }
  .site-delete { opacity: var(--site-delete-opacity, 0); }

  .site-items { margin-left: 23px; }
  .site-item {
    ${stripedListRowStyles}
    height: auto;
    min-height: var(--striped-list-row-height);
    width: 100%;
    box-sizing: border-box;
    display: grid;
    align-items: center;
    gap: 12px;
    padding: 3px 6px 3px 10px;
    border: 0;
    color: inherit;
    background-color: transparent;
    text-align: left;
  }
  .site-domain, .site-item, .site-delete { transition: none; }
  :is(.site-domain, .site-item):is(:hover, :focus-visible, :has(:focus-visible)) {
    --site-delete-opacity: 1;
    background-color: var(--app-hover-bg);
  }
  .pwd-item-username, .pwd-item-password { ${truncate} }
  .pwd-item-password { color: var(--app-text-secondary); font-family: ui-monospace, monospace; font-size: 12px; }
  .pwd-item { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto 30px; }
  .pwd-item-username { font-weight: 550; }
  .pwd-ignored-item { grid-template-columns: minmax(0, 1fr) auto; }
  .pwd-ignored-title { margin: 18px 0 6px; font-size: 14px; font-weight: 600; }
  @media (hover: none) { .site-delete { opacity: 1; } }

  @container browser-site-settings (max-width: 680px) {
    .site-header { grid-template-columns: minmax(0, 1fr) auto; gap: 9px; }
    .site-search { grid-row: 2; grid-column: 1 / -1; }
    .site-clear { grid-column: 2; grid-row: 1; }
  }
  @container browser-site-settings (max-width: 470px) {
    .site-heading h1 { font-size: 20px; }
    .site-heading { gap: 4px; }
    .site-total { flex-basis: 100%; }
    .site-items { margin-left: 12px; }
    .site-item { gap: 2px 8px; padding: 5px 6px 5px 8px; }
    .pwd-item { grid-template-columns: minmax(0, 1fr) auto 30px; }
    .pwd-item-password { grid-column: 1; grid-row: 2; }
    .pwd-item .site-link, .pwd-item .site-delete { grid-row: 1 / 3; }
    .pwd-item .site-link { grid-column: 2; }
    .pwd-item .site-delete { grid-column: 3; }
  }
`
