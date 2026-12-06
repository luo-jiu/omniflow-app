export const COLLECT_DROPPED_UPLOAD_FILES = 'fs:collect-dropped-upload-files';

export interface DesktopUploadFileEntry {
  name: string;
  size: number;
  localPath: string;
  relativePath: string;
  type?: string;
}
