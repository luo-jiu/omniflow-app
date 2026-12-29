import { panelLanguage } from './panel-i18n.js';

const { t, lang } = panelLanguage(chrome.i18n.getUILanguage());
export { t, lang };
export const byId = id => document.getElementById(id);

export function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

export function label(node, text) {
  node.title = text;
  node.setAttribute('aria-label', text);
}

export function action(text, click, className = 'action') {
  const button = element('button', className, text);
  button.addEventListener('click', click);
  return button;
}

export function describe(location) {
  return location.libraryName + ' / ' + (location.path.split('/').filter(Boolean).join(' / ') || t('root'));
}

export function localize() {
  document.documentElement.lang = lang;
  document.title = t('title');
  document.querySelectorAll('[data-t]').forEach(node => { node.textContent = t(node.dataset.t); });
  document.querySelectorAll('[data-label]').forEach(node => label(node, t(node.dataset.label)));
  document.querySelectorAll('[data-icon]').forEach(node => node.prepend(icon(node.dataset.icon)));
}
