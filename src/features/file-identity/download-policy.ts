export type DownloadSource = 'directory-tree' | 'view';

/** Views protect whole archives. An explicit directory tree download includes the complete subtree. */
export function isDownloadExcluded(node: { archiveMode?: number | null }, source: DownloadSource = 'view') {
  return source !== 'directory-tree' && Number(node.archiveMode) === 1;
}
