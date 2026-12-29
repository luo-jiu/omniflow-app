import { EditorView } from '@codemirror/view';
import type { Element as HastElement, Root } from 'hast';
import type { ActivityAnchor } from '@/features/personal-activity';

const containers = new Set(['ul', 'ol', 'li', 'blockquote', 'table', 'thead', 'tbody']);

/** Keep the Markdown hierarchy. Inline formatting and table cells belong to their enclosing block. */
export function annotateReadingBlocks() {
  return (tree: Root) => {
    function annotate(parent: Root | HastElement, section?: number) {
      for (const block of parent.children) {
        if (block.type !== 'element' || !block.position) continue;
        // Tight list items mix unwrapped prose, inline elements and block-level children.
        const heading = /^h[1-6]$/.test(block.tagName);
        if (parent.type === 'element' && parent.tagName === 'li' && !heading
          && !containers.has(block.tagName) && !['p', 'pre', 'hr'].includes(block.tagName)) continue;
        const line = block.position.start.line;
        if (heading) section = line;
        block.properties['data-reading-line'] = line;
        block.properties['data-reading-end'] = block.position.end.line;
        if (section) block.properties['data-reading-section'] = section;
        if (containers.has(block.tagName)) annotate(block, section);
      }
    }
    annotate(tree);
  };
}

function excerpt(value: string) {
  return Array.from(value.slice(0, 8000)).slice(0, 4000).join('').trim() || undefined;
}

// The dispatcher's padding cancels the scrollport's negative margin. Only
// scroll-padding reflects the actual overlap in this pane and window.
export function textViewportInset(stage: HTMLElement) {
  const style = stage.ownerDocument.defaultView?.getComputedStyle(stage);
  return parseFloat(style?.scrollPaddingTop ?? '') || 0;
}

function markdownReadingTop(stage: HTMLElement) {
  const inset = textViewportInset(stage);
  // Leave a little context below the tabs. Ignore the same sliver of the
  // preceding row when saving the first readable block after a jump.
  return stage.getBoundingClientRect().top + inset + (inset > 0 ? 8 : 0);
}

/** Find the narrowest block in document order, without scanning every row on each scroll. */
function findBlock(stage: HTMLElement, line?: number) {
  const top = line === undefined ? markdownReadingTop(stage) : 0;
  let parent: Element = stage;
  while (parent === stage || containers.has(parent.localName)) {
    const item = parent.localName === 'li';
    const blocks = item
      ? Array.from(parent.children).filter(child => child.hasAttribute('data-reading-line'))
      : parent.children;
    let start = 0, end = blocks.length;
    while (start < end) {
      const mid = (start + end) >>> 1;
      const before = line === undefined
        ? blocks[mid].getBoundingClientRect().bottom <= top + 0.5
        : Number(blocks[mid].getAttribute('data-reading-end')) < line;
      if (before) start = mid + 1;
      else end = mid;
    }
    const block = blocks[start];
    if (!block?.hasAttribute('data-reading-line')) break;
    // The parent item's own text can precede a nested list without a paragraph wrapper.
    if (item && (line === undefined
      ? block.getBoundingClientRect().top > top + 0.5
      : Number(block.getAttribute('data-reading-line')) > line)) break;
    parent = block;
  }
  return parent === stage ? undefined : parent;
}

export function markdownAnchor(stage: HTMLElement, manual = false): ActivityAnchor | undefined {
  const selection = manual ? stage.ownerDocument.getSelection() : null;
  const range = selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const selected = range && stage.contains(range.commonAncestorContainer) ? range : null;
  const first = selected?.startContainer;
  const block = (first?.nodeType === 1 ? first as Element : first?.parentElement)?.closest('[data-reading-line]')
    ?? findBlock(stage);
  if (!block) return;
  const line = Number(block.getAttribute('data-reading-line'));
  if (!line) return;
  const section = Number(block.getAttribute('data-reading-section'));
  const heading = section ? stage.querySelector(`[data-reading-line="${section}"]`) : null;
  const label = heading?.textContent?.slice(0, 256).trim() || undefined;
  return { kind: 'text', line, label, excerpt: selected ? excerpt(selected.toString()) : undefined };
}

export function revealMarkdownLine(stage: HTMLElement, line: number) {
  const block = findBlock(stage, line);
  if (!block) return false;
  stage.scrollTop += block.getBoundingClientRect().top - markdownReadingTop(stage);
  return true;
}

export function editorAnchor(view: EditorView, manual = false): ActivityAnchor {
  const { doc, selection } = view.state;
  const range = selection.main;
  const selected = manual && !range.empty;
  const offset = selected ? range.from : view.lineBlockAtHeight(view.scrollDOM.scrollTop).from;
  return {
    kind: 'text',
    line: doc.lineAt(offset).number,
    excerpt: selected ? excerpt(doc.sliceString(range.from, Math.min(range.to, range.from + 8000))) : undefined,
  };
}

export function revealEditorLine(view: EditorView, anchor: ActivityAnchor, fromMark: boolean) {
  const doc = view.state.doc;
  if (!anchor.line || anchor.line > doc.lines || anchor.line < 1 || !Number.isInteger(anchor.line)) return false;
  const line = doc.line(anchor.line);
  const start = anchor.excerpt ? line.text.indexOf(anchor.excerpt.split('\n', 1)[0]) : -1;
  const from = line.from + Math.max(0, start);
  const to = from + (anchor.excerpt?.length ?? 0);
  const select = fromMark && start >= 0 && to <= doc.length && doc.sliceString(from, to) === anchor.excerpt;
  view.dispatch({
    selection: select ? { anchor: from, head: to } : undefined,
    effects: EditorView.scrollIntoView(from, { y: 'start' }),
  });
  return true;
}
