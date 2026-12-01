import { afterEach, describe, expect, it, vi } from 'vitest';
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
