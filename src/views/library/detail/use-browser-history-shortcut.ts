import { useEffect } from 'react';
import { getDesktopPlatform } from '@/platform';
import { matchesBrowserHistoryShortcut } from '@/shared/browser-history-shortcut';

// The address bar and internal pages receive DOM keys. Native web pages send
// the same command through their owning WebContentsView.
export function useBrowserHistoryShortcut(
  target: Window | null,
  open: () => void,
  browserContent?: React.RefObject<HTMLElement>,
) {
  useEffect(() => {
    if (!target) return;
    const document = target.document;
    const keydown = (event: KeyboardEvent) => {
      const focused = document.activeElement;
      if (event.defaultPrevented || focused?.closest('[role="dialog"], [aria-modal="true"]')) return;
      if (browserContent && focused && focused !== document.body && !browserContent.current?.contains(focused)) return;
      if (!matchesBrowserHistoryShortcut(getDesktopPlatform() === 'macos', event.key, {
        meta: event.metaKey, control: event.ctrlKey, alt: event.altKey, shift: event.shiftKey,
        isComposing: event.isComposing || event.keyCode === 229, isAutoRepeat: event.repeat,
      })) return;
      event.preventDefault();
      open();
    };
    target.addEventListener('keydown', keydown);
    return () => target.removeEventListener('keydown', keydown);
  }, [target, open, browserContent]);
}
