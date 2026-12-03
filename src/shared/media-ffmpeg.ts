export interface FfmpegRuntimeStatus {
  executable: { path: string; version: string } | null;
  ffprobe: { path: string; version: string } | null;
  installer: 'homebrew' | 'download';
  installing: boolean;
}
