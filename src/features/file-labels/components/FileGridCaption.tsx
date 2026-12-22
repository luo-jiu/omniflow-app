import type { FileLabelBadge } from '@/features/tag-management/services/tag.api';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { FileLabelDots } from './FileLabelDots';

export function FileGridCaption({ title, tags }: { title: string; tags?: readonly FileLabelBadge[] }) {
  const { name, ext } = splitFileBaseNameAndExt(title);
  const keepExtension = ext.length > 0 && ext.length <= 6;
  return (
    <span className="file-label-card-caption">
      <FileLabelDots tags={tags} />
      <span className="file-label-card-title" title={title}>
        {keepExtension ? name : title}
        {keepExtension && <span className="file-label-card-extension">{title.slice(name.length)}</span>}
      </span>
    </span>
  );
}
