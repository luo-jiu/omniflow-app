import { useLayoutEffect, type RefObject } from 'react';

interface FileListBlurOptions {
  enabled: boolean;
  active?: boolean;
  onBlur: () => void;
}

export function useFileListBlur(ref: RefObject<HTMLElement>, { enabled, active = true, onBlur }: FileListBlurOptions) {
  useLayoutEffect(() => {
    if (!enabled) return;
    if (!active) {
      onBlur();
      return;
    }
    const root = ref.current;
    const doc = root?.ownerDocument;
    const host = doc?.defaultView;
    if (!root || !doc || !host) return;

    const outside = (event: Event) => {
      const target = event.target as Element;
      if (target.closest?.('.directory-context-menu')) return;
      if (!root.contains(target)) onBlur();
    };
    const unfocus = (event: FocusEvent) => { if (!event.relatedTarget) onBlur(); };
    const hide = () => { if (doc.hidden) onBlur(); };
    // A marquee or sidebar action can prevent the browser's normal focus change.
    doc.addEventListener('pointerdown', outside, true);
    doc.addEventListener('focusin', outside, true);
    root.addEventListener('focusout', unfocus);
    host.addEventListener('blur', onBlur);
    doc.addEventListener('visibilitychange', hide);
    return () => {
      doc.removeEventListener('pointerdown', outside, true);
      doc.removeEventListener('focusin', outside, true);
      root.removeEventListener('focusout', unfocus);
      host.removeEventListener('blur', onBlur);
      doc.removeEventListener('visibilitychange', hide);
    };
  }, [ref, enabled, active, onBlur]);
}
