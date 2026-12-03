import { useCallback, useRef } from 'react';

/** A page may redirect or publish metadata while its address is being edited. */
export function useBrowserAddressEditing(pageUrl: string, setInput: (value: string) => void) {
  const urlAtFocus = useRef<string | null>(null);
  const onEditingChange = useCallback((editing: boolean) => {
    if (!editing && urlAtFocus.current !== null && urlAtFocus.current !== pageUrl) setInput(pageUrl);
    urlAtFocus.current = editing ? pageUrl : null;
  }, [pageUrl, setInput]);
  return { urlAtFocus, onEditingChange };
}
