import { element, symbol, t } from './panel-dom.js';

// The desktop sends a semantic asset key, never an image URL or an SVG payload.
const sprite = 'tree-icons.svg#';
const minimalFiles = new Map([
  ['file-blank', 'generic'], ['image', 'image'], ['audio', 'audio'], ['audio-wav', 'audio'],
  ['video', 'video'], ['pdf', 'pdf'], ['file-text', 'text'],
]);

export function folderIcon(asset = 'folder-base', theme = 'material', open = false) {
  return symbol(sprite + theme + '-' + asset + (open ? '-open' : ''), 'node-icon folder-icon');
}

function fileIcon({ icon }, theme) {
  if (icon === 'warning') {
    const warning = element('span', 'file-warning', '⚠');
    warning.title = t('mismatch');
    return warning;
  }
  const minimal = minimalFiles.get(icon);
  const material = icon === 'file-text' ? 'document' : icon;
  const key = minimal && theme?.startsWith('minimal-')
    ? 'minimal-' + theme.split('-').pop() + '-file-' + minimal : 'material-' + material;
  return symbol(sprite + key, 'node-icon file-icon');
}

export function fileRow(entry, theme) {
  const row = element('div', 'tree-row');
  const file = element('div', 'node-name file-name');
  file.tabIndex = 0;
  file.title = entry.name;
  const text = element('span', 'file-label');
  const dot = entry.name.lastIndexOf('.');
  const suffix = dot > 0 && /\.[a-z0-9][a-z0-9_-]{0,31}$/i.test(entry.name) ? entry.name.slice(dot) : '';
  text.append(element('span', 'ellipsis', suffix ? entry.name.slice(0, dot) : entry.name));
  if (suffix) {
    const extension = element('span', 'ellipsis file-suffix');
    extension.append('.', suffix.slice(1));
    text.append(extension);
  }
  file.append(fileIcon(entry, theme), text);
  row.append(file);
  return row;
}
