import { ipcRequestBinary, IpcRequestError } from '@/service/request/ipcRequest';

export type ImageThumbnailVariant = 'grid' | 'cover';

export async function fetchGalleryThumbnail(
  libraryId: number,
  nodeId: number,
  variant: ImageThumbnailVariant = 'grid',
): Promise<Blob | null> {
  const isCover = variant === 'cover';
  const path = `/v1/nodes/${nodeId}/library/${libraryId}/thumbnail`;
  const response = await ipcRequestBinary(isCover ? `${path}?variant=cover` : path, (isCover ? 2 : 1) * 1024 * 1024);
  const contentType = String(response.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  // 旧版路由返回纯文本 404，节点自身的错误则走 JSON 回执。
  if (response.status === 415 || response.status === 413 || (response.status === 404 && contentType === 'text/plain')) {
    return null;
  }
  if (response.status !== 200) {
    throw new IpcRequestError('加载缩略图失败', response.status, response.apiDetails?.code, response.apiDetails);
  }
  if (response.truncated || !response.base64 || (contentType !== 'image/jpeg' && contentType !== 'image/png')) {
    throw new Error('缩略图响应无效');
  }
  // 旧版服务器忽略 variant 参数，仍会返回已裁切的方形图。
  if (isCover && response.headers['x-thumbnail-variant'] !== 'cover') return null;

  const bytes = Uint8Array.from(atob(response.base64), value => value.charCodeAt(0));
  return new Blob([bytes], { type: contentType });
}
