import { useCallback, useState } from 'react';
import {
  playlistWorkspaceKey,
  type MpdWorkspaceSource, type HlsWorkspaceSource, type ToolWorkspaceMediaHlsRequest, type ToolWorkspaceMediaMpdRequest,
} from '../types';

export const makeHlsRequest = (source: HlsWorkspaceSource, id: number): ToolWorkspaceMediaHlsRequest =>
  ({ ...source, kind: 'hls-download', id });

export const makeMpdRequest = (source: MpdWorkspaceSource, id: number): ToolWorkspaceMediaMpdRequest =>
  ({ ...source, kind: 'mpd-download', id });

type Collection<Request> = {
  owner: string;
  requests: Request[];
  nextId: number;
  activeKey: string | null;
};

export function usePlaylistWorkspaceSources<Source extends HlsWorkspaceSource | MpdWorkspaceSource, Request extends Source & { id: number }>(
  owner: string, makeRequest: (source: Source, id: number) => Request,
) {
  const [state, setState] = useState<Collection<Request>>(() => ({ owner, requests: [], nextId: 1, activeKey: null }));
  let current = state;
  if (state.owner !== owner) {
    current = { owner, requests: [], nextId: 1, activeKey: null };
    setState(current);
  }
  const append = useCallback((sources: Source[]) => {
    if (!sources.length) return;
    setState(previous => {
      if (previous.owner !== owner) return previous;
      const keys = new Set(previous.requests.map(request => playlistWorkspaceKey(request.resource)));
      const additions: Request[] = [];
      for (const source of sources) {
        const key = playlistWorkspaceKey(source.resource);
        if (keys.has(key)) continue;
        keys.add(key);
        additions.push(makeRequest(source, previous.nextId + additions.length));
      }
      if (!additions.length) return previous;
      additions.sort((a, b) => (b.resource.capturedAt || 0) - (a.resource.capturedAt || 0) || b.id - a.id);
      return { ...previous, nextId: previous.nextId + additions.length, requests: additions.concat(previous.requests) };
    });
  }, [owner, makeRequest]);
  const select = useCallback((key: string | null) => {
    setState(previous => previous.owner === owner && previous.activeKey !== key && (key === null || previous.requests.some(item => playlistWorkspaceKey(item.resource) === key))
      ? { ...previous, activeKey: key } : previous);
  }, [owner]);
  const remove = useCallback((key: string) => {
    setState(previous => {
      if (previous.owner !== owner) return previous;
      const requests = previous.requests.filter(item => playlistWorkspaceKey(item.resource) !== key);
      if (requests.length === previous.requests.length) return previous;
      return { ...previous, requests, activeKey: previous.activeKey === key ? null : previous.activeKey };
    });
  }, [owner]);
  return { requests: current.requests, activeKey: current.activeKey, select, remove, append };
}
