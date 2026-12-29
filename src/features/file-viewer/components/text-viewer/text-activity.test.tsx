import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import TestRenderer from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { editorAnchor, markdownAnchor, revealEditorLine, revealMarkdownLine } from './text-activity';
import MarkdownDocument from './markdown-document';

it('associates the visible Markdown blocks with source lines and their actual section heading', () => {
  const view = TestRenderer.create(<MarkdownDocument>{'# Coast\n\nwalk\n\n## Lake\n\nview'}</MarkdownDocument>);
  expect(view.root.findAllByType('p').map(p => [p.props['data-reading-line'], p.props['data-reading-section']]))
    .toEqual([[3, 1], [7, 5]]);
  view.unmount();
});

it.each(['li', 'tr'] as const)('maps a long Markdown %s to the selected row, including source-mode marks', tag => {
  const list = tag === 'li';
  const line = list ? 182 : 184;
  const rows = Array.from({ length: 200 }, (_, i) => list ? `- **entry ${i + 1}**` : `| entry ${i + 1} |`);
  const md = '# Notes\n\n' + (list ? '' : '| Title |\n|---|\n') + rows.join('\n');
  const view = TestRenderer.create(<MarkdownDocument>{md}</MarkdownDocument>);
  const body = view.root.findByType(list ? 'ul' : 'tbody');
  const entries = body.findAllByType(tag);
  expect(entries[179].props).toMatchObject({
    'data-reading-line': line, 'data-reading-end': line, 'data-reading-section': 1,
  });
  expect(body.findAllByType(list ? 'strong' : 'td')[179].props['data-reading-line']).toBeUndefined();

  let inset = 0;
  const stage = {
    scrollTop: 0, offsetTop: 0, getBoundingClientRect: () => ({ top: 0 }),
    querySelector: () => ({ textContent: 'Notes' }), contains: () => true,
  };
  function block(localName: string, props: Record<string, number>, children: unknown[] = []) {
    return {
      localName, children,
      hasAttribute: (key: string) => key in props, getAttribute: (key: string) => props[key],
      getBoundingClientRect: () => ({
        top: props['data-reading-line'] * 20 - stage.scrollTop,
        bottom: (props['data-reading-end'] + 1) * 20 - stage.scrollTop,
      }),
    };
  }
  const items = entries.map(entry => block(tag, entry.props));
  const container = block(list ? 'ul' : 'tbody', body.props, items);
  const range = { startContainer: { parentElement: { closest: () => items[179] } }, toString: () => 'entry 180' };
  const viewport = Object.assign(stage, {
    children: [list ? container : block('table', view.root.findByType('table').props, [container])],
    ownerDocument: {
      defaultView: { getComputedStyle: () => ({ scrollPaddingTop: inset + 'px' }) },
      getSelection: () => ({ rangeCount: 1, getRangeAt: () => range }),
    },
  }) as unknown as HTMLElement;
  expect(markdownAnchor(viewport, true)).toEqual({ kind: 'text', line, label: 'Notes', excerpt: 'entry 180' });
  expect(revealMarkdownLine(viewport, line)).toBe(true);
  expect(items[179].getBoundingClientRect().top).toBe(0);
  expect(markdownAnchor(viewport)).toEqual({ kind: 'text', line, label: 'Notes' });
  // The dispatcher padding cancels the negative margin. offsetTop remains zero
  // even though the tab strip and toolbar cover the first several rows.
  for (inset of [37, 81]) {
    expect(revealMarkdownLine(viewport, line)).toBe(true);
    expect(items[179].getBoundingClientRect().top).toBeGreaterThan(inset);
    expect(markdownAnchor(viewport)?.line).toBe(line);
    viewport.scrollTop += 20;
    expect(markdownAnchor(viewport)?.line).toBe(line + 1);
  }
  expect(revealMarkdownLine(viewport, 300)).toBe(false);
  view.unmount();
});

it('keeps the parent and nested list items distinct without treating inline elements as blocks', () => {
  const view = TestRenderer.create(<MarkdownDocument>{'- **parent**\n  - one\n  - two\n- other'}</MarkdownDocument>);
  expect(view.root.findAllByType('li').map(row => row.props['data-reading-line'])).toEqual([1, 2, 3, 4]);
  expect(view.root.findByType('strong').props['data-reading-line']).toBeUndefined();
  view.unmount();
});

it('keeps the automatic viewport line independent of selection and sends excerpts only with a deliberate mark', () => {
  const state = EditorState.create({ doc: 'Alpha\nBeta\nGamma', selection: { anchor: 6, head: 10 } });
  const dispatch = vi.fn();
  const view = { state, dispatch, scrollDOM: { scrollTop: 0 }, lineBlockAtHeight: () => ({ from: 0 }) } as unknown as EditorView;
  expect(editorAnchor(view)).toEqual({ kind: 'text', line: 1 });
  const mark = editorAnchor(view, true);
  expect(mark).toEqual({ kind: 'text', line: 2, excerpt: 'Beta' });
  expect(revealEditorLine(view, { ...mark, line: 5 }, true)).toBe(false);
  expect(dispatch).not.toHaveBeenCalled();
  expect(revealEditorLine(view, mark, true)).toBe(true);
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ selection: { anchor: 6, head: 10 } }));
});
