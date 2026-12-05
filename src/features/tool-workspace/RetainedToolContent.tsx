import { useLayoutEffect, useRef, useState } from 'react';
import ToolWorkspace from './index';
import type { ToolSession, ToolWorkspaceBinding } from './retained-workspace-store';
import { capturedInputs, useMediaProcessingQueue } from './media-processing-queue';
import { useHlsWorkspaceSources } from './hooks/useHlsWorkspaceSources';
import type { ToolWorkspaceLibraryMediaRequest, ToolWorkspaceMediaRequest } from './types';

// Consume commands only after the actual tool module has loaded. A route change
// during the initial import must leave the unconsumed work on its owning session.
export default function RetainedToolContent({ session, binding }: { session: ToolSession; binding: ToolWorkspaceBinding | null }) {
  const hls = useHlsWorkspaceSources(session.key);
  const queue = useMediaProcessingQueue();
  const [request, setRequest] = useState<ToolWorkspaceMediaRequest | null>(null);
  const [libraryRequest, setLibraryRequest] = useState<ToolWorkspaceLibraryMediaRequest | null>(null);
  const nextId = useRef(0);
  const { append } = hls;
  const { dispatch } = queue;
  const { commands } = session;
  useLayoutEffect(() => {
    for (const command of commands.splice(0)) {
      const id = ++nextId.current;
      if (command.kind === 'library-file') {
        setLibraryRequest({ id, node: command.node });
      } else if (command.kind === 'mpd-download') {
        setRequest({ ...command, id });
      } else {
        if (command.kind === 'hls-download') append(command.sources);
        else dispatch({ type: 'add', inputs: capturedInputs(command.resources) });
        setRequest({ id, kind: command.kind });
      }
    }
  }, [commands, append, dispatch]);

  return <ToolWorkspace libraryId={session.libraryId} rootNodeId={binding?.props.rootNodeId ?? null}
    selectedTreeNode={binding?.props.selectedTreeNode ?? null} selectedNodeIds={binding?.props.selectedNodeIds}
    pluginCommandRequest={binding?.props.pluginCommandRequest} visible={Boolean(binding)} mediaQueue={queue}
    mediaProcessingRequest={request} libraryMediaProcessingRequest={libraryRequest} hlsWorkspace={hls} onRefreshDirectory={session.refreshOutputDirectory} />;
}
