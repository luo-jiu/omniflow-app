import type { PreviewFileType } from '../utils/preview-file-type';

export const LOCAL_FILE_PREVIEW_PROTOCOL = 'omniflow-local-file';
export const LOCAL_TEXT_EDITOR_BYTES = 1024 * 1024;
export const LOCAL_TEXT_COPY_BYTES = 8 * 1024 * 1024;

export type LocalTextSaveResult = 'saved' | 'conflict' | 'readonly' | 'failed' | 'large';

export interface LocalFilePreviewSource {
  name: string;
  type: PreviewFileType;
  url: string;
  size: number;
  editable?: boolean;
}

export function isLocalFileUrl(value: unknown): value is `${typeof LOCAL_FILE_PREVIEW_PROTOCOL}://${string}` {
  return typeof value === 'string' && value.startsWith(`${LOCAL_FILE_PREVIEW_PROTOCOL}://`);
}
