// Each window finishes its own theme animation and enters fullscreen independently.
const windowAttributes = new Set(['data-window-fullscreen', 'data-app-theme-transition']);

// All React content belongs to the opener. Copy styles and theme, never its scripts.
export function prepareAuxiliaryDocument(child: Window) {
  const target = child.document;
  target.title = 'OmniFlow';
  target.documentElement.dataset.windowFullscreen = 'false';
  const base = target.createElement('base');
  base.href = document.baseURI;
  target.head.append(base);
  const copies = new Map<HTMLStyleElement | HTMLLinkElement, HTMLStyleElement | HTMLLinkElement>();
  const dynamicSheets = new Map<HTMLStyleElement, number>();

  function syncRules() {
    for (const [source, count] of dynamicSheets) {
      const rules = source.sheet?.cssRules;
      if (!rules || rules.length === count) continue;
      copies.get(source)!.textContent = Array.from(rules, rule => rule.cssText).join('\n');
      dynamicSheets.set(source, rules.length);
    }
  }
  function syncSources() {
    const sources = document.head.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]');
    for (const [source, copy] of copies) {
      if (!source.isConnected) {
        copy.remove();
        copies.delete(source);
        if (source instanceof HTMLStyleElement) dynamicSheets.delete(source);
      }
    }
    let previous: Element = base;
    for (const source of sources) {
      let copy = copies.get(source);
      if (!copy) {
        copy = target.importNode(source, true);
        copies.set(source, copy);
      }
      if (previous.nextElementSibling !== copy) previous.after(copy);
      previous = copy;
      if (source instanceof HTMLLinkElement) {
        (copy as HTMLLinkElement).href = source.href;
      } else if (source.textContent) {
        dynamicSheets.delete(source);
        if (copy.textContent !== source.textContent) copy.textContent = source.textContent;
      } else if (!dynamicSheets.has(source)) {
        dynamicSheets.set(source, -1);
      }
    }
    syncRules();
  }
  function syncAttributes() {
    for (const [source, dest] of [[document.documentElement, target.documentElement], [document.body, target.body]]) {
      for (const attr of Array.from(dest.attributes)) {
        if (!windowAttributes.has(attr.name) && !source.hasAttribute(attr.name)) dest.removeAttribute(attr.name);
      }
      for (const attr of Array.from(source.attributes)) {
        if (!windowAttributes.has(attr.name) && dest.getAttribute(attr.name) !== attr.value) {
          dest.setAttribute(attr.name, attr.value);
        }
      }
    }
  }
  syncAttributes();
  syncSources();
  const theme = new MutationObserver(syncAttributes);
  theme.observe(document.documentElement, { attributes: true });
  theme.observe(document.body, { attributes: true });
  const sheets = new MutationObserver(syncSources);
  sheets.observe(document.head, { subtree: true, childList: true, characterData: true, attributes: true });
  // React has inserted its CSSOM rules by the time the portal's DOM mutation batch arrives.
  // Copy new rules before the first layout can expose a button at its unstyled position.
  const classes = new MutationObserver(syncRules);
  classes.observe(target.body, { attributes: true, attributeFilter: ['class'], childList: true, subtree: true });
  return {
    syncStyles: syncSources,
    dispose() {
      theme.disconnect();
      sheets.disconnect();
      classes.disconnect();
    },
  };
}
