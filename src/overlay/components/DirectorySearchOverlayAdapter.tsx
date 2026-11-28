import DirectorySearchDialog from '@/features/file-explorer/components/directory-tree/modals/DirectorySearchDialog';
import type { OverlayResultMap } from '@/service/overlay/types';
import type { OverlayComponentProps } from '../registry';

export function DirectorySearchOverlayAdapter({
  onCancel,
}: OverlayComponentProps<null, OverlayResultMap['directory-search']>) {
  return <DirectorySearchDialog onClose={onCancel} />;
}
