import DirectorySearchDialog from '@/features/file-explorer/components/directory-tree/modals/DirectorySearchDialog';
import type { OverlayPropsMap, OverlayResultMap } from '@/service/overlay/types';
import type { OverlayComponentProps } from '../registry';

export function DirectorySearchOverlayAdapter({
  props, onResolve, onCancel,
}: OverlayComponentProps<OverlayPropsMap['directory-search'], OverlayResultMap['directory-search']>) {
  return <DirectorySearchDialog key={props.libraryId} libraryId={props.libraryId} onClose={onCancel}
    onLocate={nodeId => onResolve({ type: 'locate', nodeId })} />;
}
