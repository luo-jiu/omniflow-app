import React from 'react';
import { CreateFileOverlayAdapter } from './components/CreateFileOverlayAdapter';
import { DeleteConfirmOverlayAdapter } from './components/DeleteConfirmOverlayAdapter';
import { DirectoryContextMenuOverlayAdapter } from './components/DirectoryContextMenuOverlayAdapter';
import { DirectorySearchOverlayAdapter } from './components/DirectorySearchOverlayAdapter';
import { NodePropertiesOverlayAdapter } from './components/NodePropertiesOverlayAdapter';
import { UploadConfirmOverlayAdapter } from './components/UploadConfirmOverlayAdapter';

export type OverlayComponentProps<TProps = unknown, TResult = unknown> = {
  props: TProps;
  onResolve: (result: TResult) => void;
  onCancel: () => void;
};

export type OverlayRegistryEntry = {
  component: React.FC<OverlayComponentProps<any, any>>;
};

export const overlayRegistry: Record<string, OverlayRegistryEntry> = {
  'create-file': { component: CreateFileOverlayAdapter },
  'delete-confirm': { component: DeleteConfirmOverlayAdapter },
  'directory-context-menu': { component: DirectoryContextMenuOverlayAdapter },
  'directory-search': { component: DirectorySearchOverlayAdapter },
  'node-properties': { component: NodePropertiesOverlayAdapter },
  'upload-confirm': { component: UploadConfirmOverlayAdapter },
};
