import { cssLanguage } from '@codemirror/lang-css';
import { DOMParser } from '@xmldom/xmldom';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServerStyleSheet } from 'styled-components';
import { describe, expect, it } from 'vitest';
import { ROUNDED_OUTLINE_PATHS } from '@/shared/rounded-outline-icons';
import OutlineIcon from './outline-icon';

// The Node test environment has no layout engine. Match static class, tag and
// descendant rules against the rendered tree, ignoring interactive states.
function matches(node: Element, selector: string): boolean {
  const parts = selector.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/);
  const target = parts.pop()!;
  const has = target.match(/^(.+):has\(([^)]+)\)$/);
  if (has) return matches(node, has[1]) && Array.from(node.getElementsByTagName('*')).some(child => matches(child, has[2]));
  const [tag, ...classes] = target.split('.');
  if (tag && tag !== '*' && node.tagName !== tag) return false;
  const names = (node.getAttribute('class') || '').split(/\s+/);
  if (!classes.every(name => names.includes(name))) return false;
  if (!parts.length) return true;
  if (parts[parts.length - 1] === '>') {
    return node.parentNode?.nodeType === 1 && matches(node.parentNode as Element, parts.slice(0, -1).join(' '));
  }
  for (let parent = node.parentNode; parent?.nodeType === 1; parent = parent.parentNode) {
    if (matches(parent as Element, parts.join(' '))) return true;
  }
  return false;
}

function staticStyles(sheet: ServerStyleSheet) {
  const css = sheet.getStyleElement().map(style => style.props.dangerouslySetInnerHTML.__html).join('\n');
  const rules = cssLanguage.parser.parse(css).topNode.getChildren('RuleSet').map(rule => {
    const block = rule.getChild('Block')!;
    const selectors = css.slice(rule.from, block.from).split(',');
    const declarations = block.getChildren('Declaration').map(item => {
      const colon = css.indexOf(':', item.from);
      const key = css.slice(item.from, colon).trim();
      const value = css.slice(colon + 1, item.to).trim();
      // Hover and focus must not resize icons either.
      if (key === 'transform') expect(value).not.toMatch(/\bscale(?:3d|[xyz])?\s*\(/i);
      if (key === 'scale') expect(['1', 'none']).toContain(value);
      return [key, value] as const;
    });
    return { selectors, declarations };
  });
  return (node: Element) => Object.fromEntries(rules.flatMap(({ selectors, declarations }) =>
    selectors.some(selector => matches(node, selector)) ? declarations : []));
}

function expectOutline(icon: ReactElement) {
  const sheet = new ServerStyleSheet();
  try {
    const markup = renderToStaticMarkup(sheet.collectStyles(<button>{icon}</button>));
    const button = new DOMParser().parseFromString(markup, 'application/xml').documentElement;
    const styles = staticStyles(sheet);
    const svgs = button.getElementsByTagName('svg');
    expect(svgs.length).toBe(1);
    const svg = svgs[0];
    const slot = svg.parentNode as Element;
    expect(slot.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
    expect(styles(button).transition).toBe('none');
    expect(styles(slot)).toMatchObject({ width: '16px', height: '16px', transition: 'none' });
    const svgStyle = styles(svg);
    expect(svgStyle).toMatchObject({ color: 'inherit', fill: 'none', transition: 'none' });
    for (const size of ['width', 'height']) {
      expect(svg.getAttribute(size)).toBe('16');
      if (svgStyle[size]) expect(svgStyle[size]).toBe('16px');
    }

    const [, , width, height] = svg.getAttribute('viewBox')!.split(/[\s,]+/).map(Number);
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
    const scale = Math.min(16 / width, 16 / height);
    const shapes = Array.from(svg.getElementsByTagName('*')).filter(shape =>
      ['circle', 'ellipse', 'line', 'path', 'polygon', 'polyline', 'rect'].includes(shape.tagName));
    expect(shapes.length).toBeGreaterThan(0);
    for (const shape of shapes) {
      if (shape.tagName === 'path') expect(shape.getAttribute('d')?.trim()).toBeTruthy();
      const style = styles(shape);
      expect(style).toMatchObject({ color: 'inherit', fill: 'none', transition: 'none' });
      const paint = (key: string) => style[key] || shape.getAttribute(key) || svgStyle[key] || svg.getAttribute(key) || '';
      expect(paint('stroke')).toBe('currentColor');
      expect(paint('stroke-linecap')).toBe('round');
      expect(paint('stroke-linejoin')).toBe('round');
      // vector-effect is not inherited. A declaration on the outer SVG alone
      // would leave the 24-unit Lucide glyphs with a 0.83px stroke at 16px.
      const effect = style['vector-effect'] || shape.getAttribute('vector-effect');
      const stroke = parseFloat(paint('stroke-width'));
      expect(stroke * (effect === 'non-scaling-stroke' ? 1 : scale)).toBeCloseTo(1.25, 4);
    }
  } finally {
    sheet.seal();
  }
}

describe('Workspace outline icons', () => {
  it.each(['copy', 'history', 'bookmark', 'plus', 'home', 'upload', 'trash', 'settings', 'star', 'activity', 'wrench', 'agent', 'folder', 'tools', 'browser', 'refresh', 'back', 'forward', 'loading', 'book', 'edit', 'file', 'search', 'terminal', 'move', 'folder-plus', 'check', 'alert', 'help', 'tags'] as const)(
    'renders %s as a decorative 16px outline with a 1.25px stroke', name => expectOutline(<OutlineIcon name={name} />),
  );

  it.each(Object.keys(ROUNDED_OUTLINE_PATHS) as (keyof typeof ROUNDED_OUTLINE_PATHS)[])(
    'renders rounded %s with the same footprint and stroke', name => expectOutline(<OutlineIcon name={name} variant="rounded" />),
  );
});
