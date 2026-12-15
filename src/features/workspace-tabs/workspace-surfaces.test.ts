import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_HEADER_HEIGHT, WORKSPACE_TABS_HEIGHT } from '@/components/ui/workspace-scroll-fade';
import { WorkspaceSurfaces } from './workspace-surfaces';

function makeDocument() {
  const owner = { defaultView: { closed: false }, body: {} as HTMLElement, createElement: makeNode };
  const doc = owner as unknown as Document;
  function makeNode() {
    const children = new Set<HTMLElement>();
    const node = {
      ownerDocument: doc, parentElement: null as HTMLElement | null, hidden: false, style: {}, dataset: {},
      get childElementCount() { return children.size; },
      appendChild(child: HTMLElement) {
        child.remove(); children.add(child);
        Object.assign(child, { parentElement: node, ownerDocument: doc });
      },
      removeChild(child: HTMLElement) { children.delete(child); },
      remove() { node.parentElement?.removeChild(node as unknown as HTMLElement); node.parentElement = null; },
      querySelectorAll: () => [],
    };
    return node as unknown as HTMLElement;
  }
  owner.body = makeNode();
  return doc;
}

afterEach(() => vi.unstubAllGlobals());
describe('inactive workspace surfaces', () => {
  it.each([WORKSPACE_TABS_HEIGHT, WORKSPACE_HEADER_HEIGHT])('keeps the first block below a %ipx header in view after reflow', inset => {
    const main = makeDocument();
    vi.stubGlobal('document', main);
    const surfaces = new WorkspaceSurfaces();
    const surface = main.createElement('div');
    const visible = main.createElement('div');
    const viewport = Object.assign(main.createElement('div'), {
      scrollTop: 125, scrollLeft: 0, dataset: { workspaceScroll: 'blocks' },
      getBoundingClientRect: () => ({ top: 0 }),
    });
    Object.assign(main.defaultView!, { getComputedStyle: () => ({ scrollPaddingTop: inset + 'px' }) });
    const block = (top: number, bottom: number) => ({
      parentElement: viewport, getBoundingClientRect: () => ({ top, bottom }),
    });
    const first = block(inset - 112, inset - 12);
    const second = block(inset - 12, inset + 58);
    Object.assign(viewport, { firstElementChild: first, children: [first, second] });
    vi.spyOn(surface, 'querySelectorAll').mockImplementation(() => [viewport] as unknown as NodeListOf<HTMLElement>);
    surfaces.setParking(main.createElement('div'));
    surfaces.mount('doc', surface);
    const hide = surfaces.slot('doc', visible);
    hide();
    viewport.scrollTop = 0;
    first.getBoundingClientRect = () => ({ top: 0, bottom: 190 });
    second.getBoundingClientRect = () => ({ top: 190, bottom: 320 });
    surfaces.slot('doc', visible);
    expect(viewport.scrollTop).toBe(215);
  });

  it('restores both axes on returning to the same viewport, without moving a replacement', () => {
    const main = makeDocument();
    vi.stubGlobal('document', main);
    const surfaces = new WorkspaceSurfaces();
    const surface = main.createElement('div');
    const visible = main.createElement('div');
    const reader = { scrollTop: 380, scrollLeft: 16 };
    const replacement = { scrollTop: 24, scrollLeft: 0 };
    let viewport = reader;
    vi.spyOn(surface, 'querySelectorAll').mockImplementation(() => [viewport] as unknown as NodeListOf<HTMLElement>);
    surfaces.setParking(main.createElement('div'));
    surfaces.mount('doc', surface);
    const hide = surfaces.slot('doc', visible);
    hide();
    reader.scrollTop = reader.scrollLeft = 0;
    const hideAgain = surfaces.slot('doc', visible);
    expect(reader).toEqual({ scrollTop: 380, scrollLeft: 16 });

    reader.scrollTop = reader.scrollLeft = 0;
    hideAgain();
    const hideAtTop = surfaces.slot('doc', visible);
    expect(reader.scrollTop).toBe(0);

    reader.scrollTop = 512;
    hideAtTop();
    viewport = replacement;
    surfaces.slot('doc', visible);
    expect(replacement.scrollTop).toBe(24);
  });

  it('parks in the owning window and releases its container when contents return or close', () => {
    const main = makeDocument();
    const aux = makeDocument();
    vi.stubGlobal('document', main);
    const surfaces = new WorkspaceSurfaces();
    const parking = main.createElement('div');
    surfaces.setParking(parking);
    const first = aux.createElement('div');
    const second = aux.createElement('div');
    const releaseFirst = surfaces.mount('first', first);
    surfaces.mount('second', second);
    const auxParking = first.parentElement!;
    expect(second.parentElement).toBe(auxParking);
    expect(auxParking.hidden).toBe(true);
    const visible = aux.createElement('div');
    const hide = surfaces.slot('first', visible);
    expect(first.parentElement).toBe(visible);
    hide();
    expect(first.parentElement).toBe(auxParking);
    surfaces.setHost('second', { document: main } as Window);
    expect(second.parentElement).toBe(parking);
    expect(first.ownerDocument).toBe(aux);
    releaseFirst();
    expect(auxParking.parentElement).toBeNull();
  });
});
