import { afterEach, expect, it, vi } from 'vitest';
import { libraryWindowScope, publishLibraryWindowChange, subscribeLibraryWindowChanges } from './library-window-changes';

afterEach(() => vi.unstubAllGlobals());

it('isolates account, endpoint and library, ignores its own receipts and invalid node IDs', async () => {
  const channels = new Map<string, Set<Channel>>();
  class Channel {
    onmessage?: (event: { data: unknown }) => void;
    constructor(readonly name: string) {
      if (!channels.has(name)) channels.set(name, new Set());
      channels.get(name)!.add(this);
    }
    postMessage(data: unknown) {
      for (const other of channels.get(this.name)!) if (other !== this) other.onmessage?.({ data });
    }
    close() { channels.get(this.name)?.delete(this); }
  }
  vi.stubGlobal('window', { BroadcastChannel: Channel });
  const own = libraryWindowScope('user:1', 'srv', 3)!;
  const receive = vi.fn();
  const unsubscribe = subscribeLibraryWindowChanges(own, receive);
  for (const scope of [own, libraryWindowScope('user:2', 'srv', 3), libraryWindowScope('user:1', 'other', 3), libraryWindowScope('user:1', 'srv', 4)]) {
    publishLibraryWindowChange(scope, { kind: 'content', nodeId: 9 });
  }
  expect(receive).not.toHaveBeenCalled();
  const peer = new Channel([...channels.keys()][0]);
  peer.postMessage({ source: 'other-renderer', change: { kind: 'deleted', nodeIds: ['wrong'] } });
  expect(receive).not.toHaveBeenCalled();
  peer.postMessage({ source: 'other-renderer', change: { kind: 'content', nodeId: 9 } });
  expect(receive).toHaveBeenCalledWith({ kind: 'content', nodeId: 9 });
  unsubscribe();
  peer.postMessage({ source: 'other-renderer', change: { kind: 'content', nodeId: 10 } });
  expect(receive).toHaveBeenCalledOnce();
});
