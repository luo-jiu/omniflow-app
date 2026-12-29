import type { ActivityAnchor, ActivityMark, ActivityMarkGroup, ActivityTarget } from '../types';
import { activityRequest, activityScope, queryActivity, validId } from './activity.api';
import { notifyActivity, subscribeActivity } from './changes';

export async function queryActivityMarks(libraryId: number, options: { workId?: number; offset?: number; limit?: number } = {}) {
  const result = await activityRequest<{ groups: ActivityMarkGroup[]; hasMore: boolean }>(libraryId, 'marks', options);
  if (!Array.isArray(result?.groups) || typeof result.hasMore !== 'boolean' || result.groups.some(group =>
    !validId(group.workId) || (options.workId !== undefined && group.workId !== options.workId)
    || !Array.isArray(group.marks) || group.marks.some(mark => !validId(mark.id) || mark.workId !== group.workId
      || !validId(mark.itemId) || !mark.anchor || !mark.version || !validId(mark.revision)))) {
    throw new Error('Invalid activity marks');
  }
  return result;
}

export function subscribeActivityMarks(libraryId: number, onChange: () => void) {
  return subscribeActivity(libraryId, change => {
    if (change.type === 'marks') onChange();
  });
}

async function save(libraryId: number, body: {
  action: 'create' | 'update'; workId: number; itemId: number; version: string;
  id?: number; revision?: number; note?: string; anchor?: ActivityAnchor;
}, scope = activityScope(libraryId)) {
  const { mark } = await activityRequest<{ mark: ActivityMark }>(libraryId, 'mark', body, scope);
  if (!validId(mark?.id) || (body.id !== undefined && body.id !== mark.id)
    || mark.workId !== body.workId || mark.itemId !== body.itemId || mark.version !== body.version
    || !mark.anchor || !validId(mark.revision) || mark.revision <= (body.revision ?? 0)) {
    throw new Error('Invalid activity mark receipt');
  }
  notifyActivity(scope, { type: 'marks', workId: body.workId });
  return mark;
}

export async function createActivityMark({ libraryId, itemId, workId }: ActivityTarget, anchor: ActivityAnchor, originalVersion?: string) {
  const scope = activityScope(libraryId);
  const version = originalVersion ?? (await queryActivity(libraryId, [itemId], undefined, scope)).summaries[0]?.version;
  if (!version) throw new Error('Missing mark version');
  return save(libraryId, { action: 'create', workId, itemId, version, anchor }, scope);
}

export async function updateActivityMark(libraryId: number, mark: ActivityMark, changes: { note?: string; anchor?: ActivityAnchor }) {
  const { workId, itemId, version, id, revision } = mark;
  return save(libraryId, { action: 'update', workId, itemId, version, id, revision, note: changes.note, anchor: changes.anchor });
}

export async function deleteActivityMark(libraryId: number, { workId, id, revision }: ActivityMark) {
  const scope = activityScope(libraryId);
  const data = await activityRequest<object>(libraryId, 'mark', { action: 'delete', workId, id, revision }, scope);
  if (Object.keys(data).length !== 0) throw new Error('Invalid activity mark deletion receipt');
  notifyActivity(scope, { type: 'marks', workId });
}
