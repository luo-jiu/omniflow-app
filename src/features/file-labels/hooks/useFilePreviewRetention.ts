import { useEffect, useState } from 'react';

const HIDDEN_PREVIEW_TTL = 120_000;

// Keep the last visible thumbnails through quick switches, without keeping decoders running.
export function useFilePreviewRetention(visible: boolean, scope = 'page') {
  const [retainedScope, setRetainedScope] = useState(visible ? scope : null);
  useEffect(() => {
    if (visible) {
      setRetainedScope(scope);
      return;
    }
    if (retainedScope !== null) {
      const timeout = setTimeout(() => setRetainedScope(null), HIDDEN_PREVIEW_TTL);
      return () => clearTimeout(timeout);
    }
  }, [retainedScope, scope, visible]);
  return visible || retainedScope === scope;
}
