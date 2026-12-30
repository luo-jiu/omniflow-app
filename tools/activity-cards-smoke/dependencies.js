import { cardsPage, queryFixture, controlFixture, items } from './fixtures.js';
export { formatActivity, formatMediaProgress, formatActivityAnchor } from '@/features/personal-activity/format';

export const API_CONFIG = { BASE_URL: 'fixture:' };
export const auth = { getUserInfo: () => ({ id: 1001 }), getToken: () => 'fixture' };
export const runtimeLogger = console;
const noop = () => {};
export { activityMenuItems } from '@/features/personal-activity/controls';
export { loadActivitySummary } from '@/features/personal-activity/services/activity-store';
export { useActivityJump, useActivitySummaries } from '@/features/personal-activity/hooks';
export { consumeActivityJump } from '@/features/personal-activity/services/jump';
export const ActivityMarkButton = () => null;
const unexpectedWrite = () => { throw new Error('Unexpected write in gallery grid'); };
export { unexpectedWrite as prepareReadingActivity, unexpectedWrite as reportActivity,
  unexpectedWrite as uploadLocalPathAndCreateNode, unexpectedWrite as moveNodesBatch };
export const floatingVideoService = { getState: () => ({}), subscribe: () => noop, releaseForTab: noop };
export const useFileViewer = () => ({ setFileUrl: (url, name, fileType, nodeId, options) => {
  window.opened = { url, name, fileType, nodeId, ...options };
} });
const waitForInitialRestore = async () => 'none';
export const useViewerSession = () => ({ capture: noop, notifyRetentionChanged: noop, markInteracted: noop, waitForInitialRestore });
export const useImageFileLabelMenu = () => noop;
export const useFileLabelMenuItems = () => noop, usePrefetchFileLabelMenu = () => noop;
export const useArchiveCardRename = () => ({}), useArchiveTrashConfirmation = () => noop;
export const useLibraryDownload = () => noop, useNodePropertiesOverlay = () => ({});
export const localizeApiError = noop, softDeleteNodeSubtree = noop;
export const acknowledgeLatestPendingValue = noop, subscribeLibraryFileContentChanged = () => noop;
export const updateNodeConfig = noop, queryFolderArtworkCoverIds = async (_, id) => [9000 + id % 1000];
export const queryLibraryNodeMetadata = async (libraryId, id) => ({
  libraryId, id, name: '海岸', parentId: id === 81006 ? 79006 : 18001, type: 'dir', archiveMode: 0, builtInType: 'COMIC',
});
export const loadVideoPlaylistItemSubtitleSources = noop, getFileNodeIcon = noop;
export const getLibraryVideoDurationsRevision = () => 0, readLibraryVideoDuration = noop;
export const subscribeLibraryVideoDurations = () => noop, recordLibraryVideoDuration = noop;
export const getFileLink = () => { throw new Error('Original file access'); };
const colors = ['#d65654', '#4f81ce', '#2d9d78'];
const labels = colors.map((color, i) => ({ id: 51 + i, color, name: 'Label ' + i }));
const badgesByNode = { get: id => {
  if (id >= 58000) throw new Error('Expected file labels for the displayed folder');
  if (id >= 9300 && id < 9321 && id % 3 !== 2) return [];
  return labels.slice(0, (id % 5) || 3);
} };
export const useViewerFileLabelBadges = () => ({ containerRef: noop, badgesByNode });

export const counts = { galleryPages: [], details: 0, pages: 0, tags: 0, thumbnails: 0, batches: [], childQueries: 0 };
const delay = () => new Promise(resolve => setTimeout(resolve, 10));
export async function fetchTags() { counts.tags++; await delay(); return []; }
export async function fetchNodeDetailById(id) {
  counts.details++;
  await delay();
  return { id, libraryId: 602, type: 'dir', archiveMode: 1, updatedAt: '2026-12-29T01:00:00Z', viewMeta: '{}' };
}
export async function fetchArchiveCardsPage(params) {
  counts.pages++;
  if (params.builtInType === 'GALLERY') counts.galleryPages.push([params.offset, params.limit]);
  await delay();
  return cardsPage(params);
}
export async function getChildrenByNodeId(nodeId, libraryId) {
  if (libraryId !== 602 || nodeId !== 38003) throw new Error('Unexpected child request: ' + nodeId);
  await delay();
  return Array.from({ length: 21 }, (_, i) => ({
    id: 9300 + i, name: '海岸与潮汐 ' + (i + 1), type: 'file',
    ...(i === 7 ? { ext: 'mp4', mimeType: 'video/mp4' } : { ext: 'png', mimeType: 'image/png' }),
  }));
}

const covers = [];
export async function prepareCovers() {
  for (let i = 0; i < 12; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const ctx = canvas.getContext('2d');
    const gradient = ctx.createLinearGradient(0, 80, 400, 260);
    gradient.addColorStop(0, 'hsl(' + i * 37 + ' 55% ' + (i % 2 ? 18 : 94) + '%)');
    gradient.addColorStop(1, 'hsl(' + (i * 37 + 75) + ' 42% 58%)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 400, 300);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = 'bold 98px sans-serif';
    ctx.fillText(String(i + 1).padStart(2, '0'), 46, 126);
    for (let j = 0; j <= i + 1; j++) {
      ctx.beginPath();
      ctx.arc(335, 212, 15 * (j + 1), 0, 2 * Math.PI);
      ctx.strokeStyle = 'rgba(255,255,255,.48)';
      ctx.lineWidth = 6;
      ctx.stroke();
    }
    covers.push(await new Promise(resolve => canvas.toBlob(resolve)));
  }
}

export async function fetchGalleryThumbnail(libraryId, id) {
  if (libraryId !== 602) throw new Error('Expected isolated library');
  counts.thumbnails++;
  await delay();
  return covers[(id - 9000) % 12];
}

export async function batchGetFileLinks({ libraryId, nodeIds }) {
  if (libraryId !== 602 || nodeIds.some(id => id < 9000 || id >= 10000)) throw new Error('Invalid cover');
  return new Map(nodeIds.map(id => [id, URL.createObjectURL(covers[(id - 9000) % 12])]));
}
export async function ipcRequest(url, options) {
  const request = JSON.parse(options.body);
  if (request.libraryId !== 602) throw new Error('Unexpected library');
  await delay();
  if (url === '/v1/activity/control') return { data: controlFixture(request) };
  if (url !== '/v1/activity/query') throw new Error('Unexpected request: ' + url);
  if (request.workIds.some(id => id >= 9300 && id < 9321)) counts.childQueries++;
  counts.batches.push(request.workIds.length);
  return { data: queryFixture(request) };
}

export async function queryLibraryNames(libraryId, name) {
  if (libraryId !== 602 || name !== '雨夜') throw new Error('Unexpected search scope');
  return { entries: items.slice(0, 6).map(({ id, name }) => ({
    id, name, type: 'dir', builtInType: 'ASMR', path: '/测试/雨夜/' + name,
  })) };
}
export async function readNodeFileLabelBadges(libraryId, ids) {
  return ids.map(nodeId => ({ nodeId, tags: badgesByNode.get(nodeId) }));
}
