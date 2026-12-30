// Wire shapes follow Go's ListArchiveCardsResult and activity.QueryResult.
// IDs of a video folder, its media file, a series, its chapters and their images must not alias.
const names = ['雨夜书房', '潮汐入梦', '林间小屋', '深夜唱片店 · 海边的小城与一个人的旅行手记'];
export const items = Array.from({ length: 1000 }, (_, i) => ({
  id: 8000 + i, name: names[i % 4] + ' ' + (i + 1), coverNodeId: 9000 + i,
  sortOrder: i, viewMeta: '{}', cardKind: 'media',
}));
const collection = { cardKind: 'collection' };
function card(item, type, nested) {
  const i = item.sortOrder % 12;
  const id = item.id + ({ ASMR: 0, COMIC: nested ? 40000 : 10000, VIDEO: 20000, GALLERY: 30000 })[type];
  if (type === 'COMIC') {
    if (nested) return { ...item, id, pageCount: 32, chapterIndex: item.sortOrder + 1 };
    if ([1, 4, 5, 6, 7].includes(i)) return {
      ...item, id, ...collection, chapterCount: i === 6 ? undefined : i === 4 ? 150 : 100,
      previewCoverNodeIds: [item.coverNodeId],
    };
    return { ...item, id, pageCount: 32 };
  }
  if (type === 'VIDEO') {
    if ([1, 4, 5].includes(i)) return {
      ...item, id, ...collection, episodeCount: i === 4 ? 150 : 9,
      previewItems: Array.from({ length: 9 }, (_, n) => ({
        mediaNodeId: 72000 + 9 * item.sortOrder + n, coverNodeId: 9000 + (i + n) % 12,
      })),
    };
    return { ...item, id, mediaNodeId: 58000 + item.sortOrder, durationSeconds: 2200 };
  }
  if (type === 'GALLERY') {
    if (i === 4) return { ...item, id, coverNodeId: undefined, imageCount: 0, videoCount: 1 };
    const album = [2, 5].includes(i) ? { ...collection, albumCount: 19 }
      : [1, 3].includes(i) ? { imageCount: 20, videoCount: 1 } : { imageCount: 24, videoCount: 0 };
    return { ...item, id, ...album, coverNode: {
      id: item.coverNodeId, name: 'cover.png', type: 'file', ext: 'png', mimeType: 'image/png', fileSize: 4217,
    } };
  }
  return { ...item, ...[
    { trackCount: 8, durationSeconds: 3820 }, { trackCount: 4 }, { trackCount: 2 }, { trackCount: 6, durationSeconds: 3240 },
    { trackCount: 150 }, { trackCount: 1 }, { trackCount: 1 }, { trackCount: 4 },
    { trackCount: 8 }, { trackCount: 1 }, { trackCount: 7 }, {},
  ][i] };
}
export function cardsPage({ libraryId, builtInType, nodeId, offset, limit }) {
  if (libraryId !== 602 || !['ASMR', 'COMIC', 'VIDEO', 'GALLERY'].includes(builtInType)) throw new Error('Invalid archive');
  if (![1700, 18001].includes(nodeId)) throw new Error('Unplanned folder request: ' + nodeId);
  const nested = nodeId === 18001;
  const total = nested ? 100 : items.length;
  const page = items.slice(offset, Math.min(total, offset + limit)).map(item => card(item, builtInType, nested));
  return { items: page, total, offset, limit, hasMore: offset + page.length < total };
}

const yesterday = new Date(Date.now() - 86400000).toISOString();
const finished = { completed: true, completionSource: 'manual' };
const cleared = new Set();
export const controls = [];
function activity(workId) {
  const i = (workId % 1000) % 12;
  const itemId = 100000 + workId;
  if (workId >= 58000) {
    if ([1, 4, 5].includes(i)) throw new Error('Unexpected episode lookup');
    if (i === 6) return { itemId: workId, trialSeconds: 9, anchor: { kind: 'video', seconds: 83 } };
    if (i === 7) return { trialSeconds: 9 };
    return i === 0 ? { itemId: workId, anchor: { kind: 'video', seconds: 1122 } } : i === 2 ? finished : null;
  }
  if (workId >= 48000) {
    return i === 3 ? { itemId, anchor: { kind: 'comic', page: 7, totalPages: 32 } } : null;
  }
  if (workId >= 38000) {
    if (i === 0) return { itemId, anchor: { kind: 'image', page: 18, totalPages: 24 } };
    if (i === 1) return { itemId, anchor: { kind: 'video', index: 8, seconds: 83 }, touched: 1, totalItems: 21 };
    if (i === 2) return { itemId, sourceWorkId: 91001, sourceWorkName: '夏日旅行 · 沿苏醒的河流往北走，直到最远的海岸线', anchor: { kind: 'image', page: 18, totalPages: 20 } };
    return null;
  }
  if (workId >= 28000) {
    if (![1, 4, 5].includes(i)) throw new Error('Video summary queried the folder instead of its media file');
    if (i === 4) return { itemId, anchor: { kind: 'video', index: 123, seconds: 45296 }, touched: 123, totalItems: 150 };
    if (i === 1) return { itemId, anchor: { kind: 'video', index: 4, seconds: 492 }, touched: 4, totalItems: 9 };
    return null;
  }
  if (workId >= 18000) {
    if (i === 0) return { itemId, anchor: { kind: 'comic', page: 23, totalPages: 32 } };
    if (i === 6) return { itemId, chapterId: 81006, sourceWorkId: 81006, sourceWorkName: '第二季 / 海岸',
      anchor: { kind: 'comic', page: 456, totalPages: 560 } };
    if (i === 1) return { itemId: 148003, chapterId: 48003, sourceWorkId: 48003, sourceWorkName: '海岸', anchor: { kind: 'comic', index: 4, page: 7, totalPages: 32 } };
    if (i === 4) return { itemId, chapterId: 81004, sourceWorkId: 81004, sourceWorkName: '海上', anchor: { kind: 'comic', index: 123, page: 456, totalPages: 560 } };
    return i === 2 || i === 7 ? finished : null;
  }
  if (i === 4) return { itemId, anchor: { kind: 'audio', index: 123, seconds: 45296 }, touched: 123, totalItems: 150 };
  if (i % 4 === 0) return { itemId, anchor: { kind: 'audio', index: 3, seconds: 756 }, touched: 3, totalItems: 8 };
  if (i === 1) return { itemId, trialSeconds: 9, anchor: { kind: 'audio', index: 2, seconds: 83 }, touched: 1, totalItems: 4 };
  if (i % 4 === 1) return { trialSeconds: 9 };
  if (i === 2) return { completed: true, completedItems: 2, totalItems: 2, touched: 2 };
  if (i === 6) return { completed: true, completedItems: 1, totalItems: 1, plays: 6 };
  if (i === 10) return { ...finished, totalItems: 7 };
  return null;
}

export function queryFixture({ workIds }) {
  const summaries = workIds.map(workId => {
    const history = !cleared.has(workId) && activity(workId);
    return { workId, version: 'fixture-' + workId, clearVersion: cleared.has(workId) ? 1 : 0,
      ...(history && { ...history, lastUsedAt: yesterday }) };
  });
  return { enabled: true, generation: 1, summaries };
}

export function controlFixture({ action, workId }) {
  if (action !== 'clear' || ![18000, 18001, 58000, 38000, 8000].includes(workId)) throw new Error('Unexpected control');
  const chapters = workId === 18001 ? Array.from({ length: 100 }, (_, i) => 48000 + i) : undefined;
  for (const id of [workId, ...(chapters ?? [])]) cleared.add(id);
  controls.push(workId);
  return { enabled: true, generation: 1, clearedChapters: chapters };
}
