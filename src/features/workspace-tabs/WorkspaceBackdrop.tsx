import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import styled from 'styled-components';

export interface WorkspaceBackdropTarget {
  element: HTMLDivElement;
  setBackground: (paint: ReactElement | null) => void;
}

const Surface = styled.div`
  position: absolute;
  inset: 0;
  isolation: isolate;
  overflow: clip;
  pointer-events: none;

  > .workspace-light {
    position: absolute;
    inset: 0;
    z-index: -2;
    opacity: 0;
    &[data-visible] { opacity: 1; }
    @media (prefers-reduced-motion: no-preference) {
      transition: opacity 480ms ease-in-out;
    }
  }
`;

// Keep the paint slot mounted so a quick return reverses the same CSS transition.
// Only decorative gradients live here. Media, artwork and controls leave with the tab.
export function WorkspaceBackdrop({ windowId, register }: {
  windowId: string;
  register: (id: string, target: WorkspaceBackdropTarget | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const [layer, setLayer] = useState<{ paint: ReactElement; visible: boolean } | null>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    register(windowId, {
      element,
      setBackground: paint => setLayer(current =>
        paint ? { paint, visible: true } : current && { ...current, visible: false }),
    });
    return () => register(windowId, null);
  }, [register, windowId]);

  useLayoutEffect(() => {
    if (!layer || layer.visible || !light.current) return;
    const transitions = light.current.getAnimations();
    if (!transitions.length) return setLayer(null);
    let cancelled = false;
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (!cancelled) setLayer(current => current === layer ? null : current);
    });
    return () => { cancelled = true; };
  }, [layer]);

  return <Surface className="workspace-backdrop" ref={host}>
    <div ref={light} className="workspace-light" aria-hidden="true" data-visible={layer?.visible || undefined}>
      {layer?.paint}
    </div>
  </Surface>;
}
