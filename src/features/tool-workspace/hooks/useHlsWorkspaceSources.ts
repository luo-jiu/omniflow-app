import { useCallback, useState } from 'react';
import { hlsWorkspaceKey, type HlsWorkspaceSelection, type HlsWorkspaceSource, type ToolWorkspaceMediaHlsRequest } from '../types';

type Collection = {
  owner: string;
  requests: ToolWorkspaceMediaHlsRequest[];
  nextId: number;
  activeKey: string | null;
};

export function useHlsWorkspaceSources(owner: string): HlsWorkspaceSelection & { append: (sources: HlsWorkspaceSource[]) => void } {
  const [state, setState] = useState<Collection>(() => ({ owner, requests: [], nextId: 1, activeKey: null }));
  let current = state;
  if (state.owner !== owner) {
    current = { owner, requests: [], nextId: 1, activeKey: null };
    setState(current);
  }
  const append = useCallback((sources: HlsWorkspaceSource[]) => {
    if (!sources.length) return;
    setState(previous => {
      if (previous.owner !== owner) return previous;
      const keys = new Set(previous.requests.map(request => hlsWorkspaceKey(request.resource)));
      const additions: ToolWorkspaceMediaHlsRequest[] = [];
      for (const source of sources) {
        const key = hlsWorkspaceKey(source.resource);
        if (keys.has(key)) continue;
        keys.add(key);
        additions.push({ ...source, kind: 'hls-download', id: previous.nextId + additions.length });
      }
      if (!additions.length) return previous;
      additions.sort((a, b) => (b.resource.capturedAt || 0) - (a.resource.capturedAt || 0) || b.id - a.id);
      return { ...previous, nextId: previous.nextId + additions.length, requests: additions.concat(previous.requests) };
    });
  }, [owner]);
  const onSelectHls = useCallback((key: string | null) => {
    setState(previous => previous.owner === owner && previous.activeKey !== key && (key === null || previous.requests.some(item => hlsWorkspaceKey(item.resource) === key))
      ? { ...previous, activeKey: key } : previous);
  }, [owner]);
  const onRemoveHls = useCallback((key: string) => {
    setState(previous => {
      if (previous.owner !== owner) return previous;
      const requests = previous.requests.filter(item => hlsWorkspaceKey(item.resource) !== key);
      if (requests.length === previous.requests.length) return previous;
      return { ...previous, requests, activeKey: previous.activeKey === key ? null : previous.activeKey };
    });
  }, [owner]);
  return { hlsRequests: current.requests, activeHlsKey: current.activeKey, onSelectHls, onRemoveHls, append };
}
