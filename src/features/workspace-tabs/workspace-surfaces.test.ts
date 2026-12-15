import { afterEach, describe, expect, it, vi } from 'vitest';
import { WORKSPACE_HEADER_HEIGHT, WORKSPACE_TABS_HEIGHT } from '@/components/ui/workspace-scroll-fade';
import { WorkspaceSurfaces } from './workspace-surfaces';
import { ViewerParking } from '@/features/file-viewer/session/viewer-parking';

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
  it('captures reading anchors before parking, resumes live reads on return and releases the binding', () => {
    const doc = makeDocument();
    vi.stubGlobal('document', doc);
    const surfaces = new WorkspaceSurfaces();
    const reader = doc.createElement('div');
    const slot = doc.createElement('div');
    slot.dataset.workspaceContentSlot = 'doc';
    surfaces.setParking(doc.createElement('div') as HTMLDivElement);
    const parking = new ViewerParking();
    const capture = vi.fn(() => ({ position: reader.parentElement === slot ? 184 : 0 }));
    const binding = parking.bind('gallery_archive', { capture, restore: vi.fn(), suspend: vi.fn(),
      resume: vi.fn(), estimateSnapshotBytes: () => 32, getPinReasons: () => [] });
    const notify = vi.fn();
    const unsubscribe = surfaces.subscribeMounts(notify);
    const unmount = surfaces.mount('doc', reader, parking);
    const hide = surfaces.slot('doc', slot);
    hide();
    expect(binding.adapter.capture()).toEqual({ position: 184 });
    expect(capture).toHaveBeenCalledOnce();
    const hideAgain = surfaces.slot('doc', slot);
    expect(binding.adapter.capture()).toEqual({ position: 184 });
    binding.release();
    hideAgain();
    expect(capture).toHaveBeenCalledTimes(2);
    expect(surfaces.isMounted('doc')).toBe(true);
    expect(notify).toHaveBeenCalledOnce();
    unmount();
    expect(surfaces.isMounted('doc')).toBe(false);
    expect(notify).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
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

  function tearOffReader() {
    const main = makeDocument();
    const aux = makeDocument();
    vi.stubGlobal('document', main);
    const view = Object.assign(new EventTarget(), { document: aux, innerWidth: 0, innerHeight: 0 });
    Object.assign(aux, { defaultView: view });
    const surfaces = new WorkspaceSurfaces();
    const surface = main.createElement('div');
    const reader = { scrollTop: 320, scrollLeft: 12 };
    vi.spyOn(surface, 'querySelectorAll').mockImplementation(() => [reader] as unknown as NodeListOf<HTMLElement>);
    surfaces.setParking(main.createElement('div'));
    const unmount = surfaces.mount('doc', surface);
    const hide = surfaces.slot('doc', main.createElement('div'));
    hide();
    reader.scrollTop = reader.scrollLeft = 0;
    surfaces.setHost('doc', aux.defaultView!);
    const detach = surfaces.slot('doc', aux.createElement('div'));
    return { main, view, surfaces, reader, detach, unmount };
  }

  it('restores a detached reader once the new window has a usable viewport', () => {
    const { view, reader } = tearOffReader();
    view.innerWidth = 900;
    view.dispatchEvent(new Event('resize'));
    expect(reader).toEqual({ scrollTop: 0, scrollLeft: 0 });
    view.innerHeight = 700;
    view.dispatchEvent(new Event('resize'));
    expect(reader).toEqual({ scrollTop: 320, scrollLeft: 12 });
    reader.scrollTop = 480;
    view.dispatchEvent(new Event('resize'));
    expect(reader.scrollTop).toBe(480);
  });

  it.each(['dock', 'close'])('cancels pending window layout on an immediate %s', action => {
    const { main, view, surfaces, reader, detach, unmount } = tearOffReader();
    const remove = vi.spyOn(view, 'removeEventListener');
    if (action === 'dock') {
      detach();
      surfaces.setHost('doc', { document: main } as Window);
      surfaces.slot('doc', main.createElement('div'));
      expect(reader.scrollTop).toBe(320);
    } else {
      unmount();
    }
    expect(remove).toHaveBeenCalledWith('resize', expect.any(Function));
    reader.scrollTop = 42;
    view.innerWidth = 900;
    view.innerHeight = 700;
    view.dispatchEvent(new Event('resize'));
    expect(reader.scrollTop).toBe(42);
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
