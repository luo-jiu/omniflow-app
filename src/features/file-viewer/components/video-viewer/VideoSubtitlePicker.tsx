import LibraryNodePickerModal, { type LibraryNodePickerReads } from '@/features/file-explorer/components/library-node-picker-modal';
import {
  readPickerBranch, readPickerRoot, resolvePickerStartPath,
} from '@/features/file-explorer/components/library-node-picker-modal/model';
import type { FileViewerSubtitleSource } from '@/contexts/file-viewer.context';
import { buildVideoSubtitleSources, isVideoSubtitleSourceNode } from '@/features/file-viewer/utils/video-subtitle-sources';
import { useI18n } from '@/shared/i18n/react';

const subtitleReads: LibraryNodePickerReads = {
  readPickerRoot,
  resolvePickerStartPath,
  async readPickerBranch(...args) {
    const branch = await readPickerBranch(...args);
    if (branch.state !== 'ready') return branch;
    return { ...branch, nodes: branch.nodes.filter(node => node.type === 'dir' || isVideoSubtitleSourceNode(node)) };
  },
};

export function VideoSubtitlePicker({ libraryId, initialNodeId, getPopupContainer, onCancel, onPick }: {
  libraryId: number;
  initialNodeId?: number | null;
  getPopupContainer: () => HTMLElement;
  onCancel: () => void;
  onPick: (source: FileViewerSubtitleSource) => void;
}) {
  const { t } = useI18n();
  return (
    <LibraryNodePickerModal
      visible displayMode="files" libraryId={libraryId} initialNodeId={initialNodeId}
      getPopupContainer={getPopupContainer} reads={subtitleReads}
      title={t('viewer.video.pickLibrarySubtitle')} confirmText={t('viewer.video.useOnce')}
      onCancel={onCancel}
      onConfirm={({ node }) => {
        if (node.libraryId !== libraryId) return;
        const [source] = buildVideoSubtitleSources([node], libraryId);
        if (source) onPick(source);
      }}
    />
  );
}
