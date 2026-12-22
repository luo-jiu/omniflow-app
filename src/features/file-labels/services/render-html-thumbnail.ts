import { html, parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';

const WIDTH = 720;
const HEIGHT = 960;

// Rebuild a small image from an offline syntax tree. Never parse the file with a
// browser document, copy arbitrary attributes, or mount its markup in the app.
const ELEMENTS = new Set([
  'body', 'main', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'div', 'span',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote', 'pre', 'code',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'b', 'strong', 'small', 'em', 'i', 'a', 'button',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'figure', 'figcaption', 'time', 'mark',
]);
const PROPERTIES = new Set([
  'color', 'background', 'background-color', 'background-image', 'border', 'border-left', 'border-radius',
  'font', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align',
  'display', 'flex-direction', 'justify-content', 'align-items', 'place-items', 'gap',
  'margin', 'margin-top', 'margin-bottom', 'padding', 'width', 'max-width', 'height', 'min-height',
]);

function declarations(css: string) {
  const safe: string[] = [];
  for (const part of css.split(';')) {
    const colon = part.indexOf(':');
    const key = part.slice(0, colon).trim().toLowerCase();
    const value = part.slice(colon + 1).trim();
    if (colon < 1 || !PROPERTIES.has(key) || value.length > 200) continue;
    // Only simple CSS tokens and color functions. No quotes, escapes, comments,
    // custom properties, resource functions or at-rules can enter the image.
    if (!/^[\w\s.,#%()/+-]+$/.test(value) || /\d{5}/.test(value.replace(/#[\da-f]{3,8}\b/gi, ''))) continue;
    if (value.replace(/\b(?:rgba?|hsla?|linear-gradient|radial-gradient)\(/gi, '').includes('(')) continue;
    // Chromium resolves viewport units against the scaled image in the grid.
    // Keep the page layout identical at every thumbnail size.
    const sized = value.replace(/(\d*\.?\d+)[dls]?v(w|h|min|max)\b/gi, (_, size, unit) => {
      const dimension = /^(w|min)$/i.test(unit) ? WIDTH : HEIGHT;
      return Number(size) * dimension / 100 + 'px';
    });
    safe.push(key + ':' + sized);
  }
  return safe.join(';');
}

function styles(css: string) {
  const rules: string[] = [];
  for (const rule of css.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
    const brace = rule.lastIndexOf('{');
    const selector = rule.slice(0, brace).trim();
    if (brace < 1 || selector.length > 100 || !/^[\w\s.#*,-]+$/.test(selector)) continue;
    const body = declarations(rule.slice(brace + 1));
    if (body) rules.push(selector + '{' + body + '}');
  }
  return rules.join('');
}

function escapeText(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attributes(node: Tree.Element) {
  let result = '';
  for (const { name, value } of node.attrs) {
    if ((name === 'class' || name === 'id') && /^[\w\s-]{1,120}$/.test(value)) {
      result += ' ' + name + '="' + value + '"';
    }
    if (name === 'style') result += ' style="' + declarations(value) + '"';
  }
  return result;
}

export function renderHtmlThumbnail(source: string): string | null {
  const document = parse(source);
  const root = document.childNodes.find((node): node is Tree.Element => node.nodeName === 'html');
  if (!root) return null;
  let css = '';
  let title = '';
  let remaining = 240;
  let characters = 4096;
  let hasContent = false;

  function draw(node: Tree.ChildNode, depth: number): string {
    if (depth > 16 || remaining-- <= 0 || characters <= 0) return '';
    if ('value' in node) {
      const text = Array.from(node.value).slice(0, characters).join('');
      characters -= text.length;
      if (text.trim()) hasContent = true;
      return escapeText(text);
    }
    if (!('tagName' in node) || node.namespaceURI !== html.NS.HTML || node.attrs.some(attr => attr.name === 'hidden')) return '';
    const tag = node.tagName;
    if (tag === 'style' || tag === 'title') {
      const text = node.childNodes.map(child => 'value' in child ? child.value : '').join('');
      if (tag === 'style') css += styles(text);
      else title = escapeText(Array.from(text.trim()).slice(0, 160).join(''));
      return '';
    }
    if (tag !== 'head' && !ELEMENTS.has(tag)) return '';
    const content = node.childNodes.map(child => draw(child, depth + 1)).join('');
    if (tag === 'head') return '';
    return '<' + tag + attributes(node) + '>' + content + '</' + tag + '>';
  }

  let body = root.childNodes.map(child => draw(child, 0)).join('');
  if (!hasContent) {
    if (!title) return null;
    body = '<body style="display:grid;place-items:center;text-align:center"><h1>' + title + '</h1></body>';
  }
  // SVG image mode provides a separate viewport for the static layout. The
  // caller only ever uses this URL as an <img>, never a navigable document.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}">`
    + '<foreignObject width="100%" height="100%"><html xmlns="http://www.w3.org/1999/xhtml"' + attributes(root) + '>'
    + `<style>html{height:100%}body{min-height:${HEIGHT}px;overflow-wrap:anywhere} @scope (html){` + css + '}</style>'
    + body + '</html></foreignObject></svg>';
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
