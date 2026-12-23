import {
  createLibraryTag,
  readNodeFileLabelBadges,
  readNodeTags,
  updateNodeTags,
  type NodeFileLabelBadgesEntry,
  type TagItem,
} from '@/features/tag-management/services/tag.api';

const BADGE_BATCH_SIZE = 100;
const TAG_DELTA_BATCH_SIZE = 100;
const PATCH_CONCURRENCY = 4;

export async function readFileLabelMembership(
  libraryId: number,
  nodeIds: readonly number[],
  isCurrent: () => boolean,
): Promise<NodeFileLabelBadgesEntry[]> {
  const entries: NodeFileLabelBadgesEntry[] = [];
  for (let offset = 0; offset < nodeIds.length && isCurrent(); offset += BADGE_BATCH_SIZE) {
    entries.push(...await readNodeFileLabelBadges(libraryId, nodeIds.slice(offset, offset + BADGE_BATCH_SIZE)));
  }
  return entries;
}

export async function createFileLabel(libraryId: number, label: { name: string; color: string; presetKey?: TagItem['presetKey'] }): Promise<TagItem> {
  const result = await createLibraryTag(libraryId, {
    name: label.name,
    color: label.color,
    usage: 'file_label',
    presetKey: label.presetKey ?? undefined,
  });
  if (!result || !Number.isSafeInteger(result.id) || result.id <= 0 || result.libraryId !== libraryId
    || result.usage !== 'file_label' || (label.presetKey && result.presetKey !== label.presetKey)) {
    throw new Error('无法核对新标签，请刷新后确认');
  }
  return result;
}

type FileLabelDelta = { nodeId: number; addTagIds: number[]; removeTagIds: number[] };

function matchesDesiredLabels(ids: readonly number[], change: FileLabelDelta): boolean {
  const tagIds = new Set(ids);
  return change.addTagIds.every(id => tagIds.has(id)) && change.removeTagIds.every(id => !tagIds.has(id));
}

async function writeChange(libraryId: number, change: FileLabelDelta, isCurrent: () => boolean) {
  const size = Math.max(change.addTagIds.length, change.removeTagIds.length);
  let latestTags: number[] = [];
  for (let offset = 0; offset < size && isCurrent(); offset += TAG_DELTA_BATCH_SIZE) {
    const receipt = await updateNodeTags(change.nodeId, {
      libraryId,
      addTagIds: change.addTagIds.slice(offset, offset + TAG_DELTA_BATCH_SIZE),
      removeTagIds: change.removeTagIds.slice(offset, offset + TAG_DELTA_BATCH_SIZE),
    });
    latestTags = receipt.tagIds;
  }
  return latestTags;
}

export async function applyFileLabelChanges(
  libraryId: number,
  nodeIds: readonly number[],
  desired: ReadonlyMap<number, boolean>,
  membership: readonly NodeFileLabelBadgesEntry[],
  isCurrent: () => boolean,
) {
  const baseline = new Map(membership.map(entry => [entry.nodeId, new Set(entry.tags.map(tag => tag.id))]));
  const changes: FileLabelDelta[] = nodeIds.flatMap(nodeId => {
    const tags = baseline.get(nodeId);
    const addTagIds: number[] = [];
    const removeTagIds: number[] = [];
    desired.forEach((checked, id) => {
      if (checked && !tags?.has(id)) addTagIds.push(id);
      if (!checked && tags?.has(id)) removeTagIds.push(id);
    });
    return addTagIds.length || removeTagIds.length ? [{ nodeId, addTagIds, removeTagIds }] : [];
  });
  return applyFileLabelDeltas(libraryId, changes, isCurrent);
}

// Label results already identify direct bindings, even when their badges are offscreen.
export function removeFileLabelFromNodes(
  libraryId: number,
  nodeIds: readonly number[],
  tagId: number,
  isCurrent: () => boolean,
) {
  const changes = [...new Set(nodeIds)].map(nodeId => ({ nodeId, addTagIds: [], removeTagIds: [tagId] }));
  return applyFileLabelDeltas(libraryId, changes, isCurrent);
}

async function applyFileLabelDeltas(libraryId: number, changes: FileLabelDelta[], isCurrent: () => boolean) {
  const updated: number[] = [];
  const unresolved: FileLabelDelta[] = [];
  for (let offset = 0; offset < changes.length && isCurrent(); offset += PATCH_CONCURRENCY) {
    const batch = changes.slice(offset, offset + PATCH_CONCURRENCY);
    const outcomes = await Promise.allSettled(batch.map(change => writeChange(libraryId, change, isCurrent)));
    outcomes.forEach((outcome, index) => {
      const change = batch[index];
      if (outcome.status === 'fulfilled' && matchesDesiredLabels(outcome.value, change)) {
        updated.push(change.nodeId);
      } else {
        unresolved.push(change);
      }
    });
  }
  if (unresolved.length === 0 || !isCurrent()) return { updated, unresolved: unresolved.map(change => change.nodeId) };

  // 请求失败时只核对已发送的变更，不能直接把未确认的结果当成已保存。
  const unconfirmed: number[] = [];
  for (let offset = 0; offset < unresolved.length && isCurrent(); offset += PATCH_CONCURRENCY) {
    const batch = unresolved.slice(offset, offset + PATCH_CONCURRENCY);
    const outcomes = await Promise.allSettled(batch.map(change => readNodeTags(change.nodeId, libraryId, 'file_label')));
    outcomes.forEach((outcome, index) => {
      const change = batch[index];
      if (outcome.status === 'fulfilled' && matchesDesiredLabels(outcome.value.tagIds, change)) {
        updated.push(change.nodeId);
      } else {
        unconfirmed.push(change.nodeId);
      }
    });
  }
  return { updated, unresolved: unconfirmed };
}
