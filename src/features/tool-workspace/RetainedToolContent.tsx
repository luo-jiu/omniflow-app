import { useLayoutEffect, useRef, useState } from 'react';
import ToolWorkspace from './index';
import type { ToolSession, ToolWorkspaceBinding } from './retained-workspace-store';
import { capturedInputs, libraryInputs, useMediaProcessingQueue } from './media-processing-queue';
import { makeHlsRequest, makeMpdRequest, usePlaylistWorkspaceSources } from './hooks/usePlaylistWorkspaceSources';
import type { ToolWorkspaceMediaRequest } from './types';

// Consume commands only after the actual tool module has loaded. A route change
// during the initial import must leave the unconsumed work on its owning session.
export default function RetainedToolContent({ session, binding }: { session: ToolSession; binding: ToolWorkspaceBinding | null }) {
  const hls = usePlaylistWorkspaceSources(session.key, makeHlsRequest);
  const mpd = usePlaylistWorkspaceSources(session.key, makeMpdRequest);
  const queue = useMediaProcessingQueue();
  const [request, setRequest] = useState<ToolWorkspaceMediaRequest | null>(null);
  const nextId = useRef(0);
  const { append: appendHls } = hls;
  const { append: appendMpd } = mpd;
  const { dispatch } = queue;
  const { commands } = session;
  useLayoutEffect(() => {
    for (const command of commands.splice(0)) {
      const id = ++nextId.current;
      if (command.kind === 'library-file') {
        if (command.node.libraryId !== session.libraryId) continue;
        const inputs = libraryInputs([command.node]);
        if (!inputs.length) continue;
        dispatch({ type: 'add', inputs, selectOnly: true });
        setRequest({ id, kind: 'resources' });
        continue;
      }
      if (command.kind === 'hls-download') appendHls(command.sources);
      else if (command.kind === 'mpd-download') appendMpd(command.sources);
      else dispatch({ type: 'add', inputs: capturedInputs(command.resources) });
      setRequest({ id, kind: command.kind });
    }
  }, [commands, appendHls, appendMpd, dispatch, session.libraryId]);

  return <ToolWorkspace libraryId={session.libraryId} rootNodeId={binding?.props.rootNodeId ?? null}
    selectedTreeNode={binding?.props.selectedTreeNode ?? null} selectedNodeIds={binding?.props.selectedNodeIds}
    pluginCommandRequest={binding?.props.pluginCommandRequest} visible={Boolean(binding)} mediaQueue={queue}
    mediaProcessingRequest={request}
    hlsWorkspace={{ hlsRequests: hls.requests, activeHlsKey: hls.activeKey, onSelectHls: hls.select, onRemoveHls: hls.remove }}
    mpdWorkspace={{ mpdRequests: mpd.requests, activeMpdKey: mpd.activeKey, onSelectMpd: mpd.select, onRemoveMpd: mpd.remove }}
    onRefreshDirectory={session.refreshOutputDirectory} />;
}
