import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { FileLabelDots } from './FileLabelDots';

export function FileGridCaption({ title, tags }: { title: string; tags?: readonly FileLabelBadge[] }) {
  return (
    <span className="file-label-card-caption">
      <FileLabelDots tags={tags} />
      <span className="file-label-card-title" title={title}>{title}</span>
    </span>
  );
}
