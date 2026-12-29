import React, { useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import type { MessageKey, Translate } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { Button, Empty, Toast } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import { TransferList, TransferPlaceholder, TransferRow, type TaskTone } from '@/modules/transfer-center/components/TransferList';
import { workspaceToolbarIconButtonStyles } from '@/components/ui/workspace-toolbar-styles';
import { getDirectoryBuiltInIcon, getFileNodeIcon } from '@/features/file-explorer/utils/file-node-icon';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { uploadManager } from '@/utils/uploadManager';
import type { UploadTask } from '@/modules/upload-center/model/upload-task.types';
import type { UploadTaskSummary } from '@/modules/upload-center/model/upload-task.store';
import { formatETA, formatRate } from '@/modules/upload-center/utils';

const Body = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;

  .icon-button {
    ${workspaceToolbarIconButtonStyles}
    flex: none;
  }

  .record-delete:hover:not(:disabled) {
    color: var(--app-danger-text);
  }

  .group-more { padding: 8px 12px; text-align: center; }
  .task-icon {
    background: transparent;
    color: var(--app-text-secondary);
  }
  .task-icon img { width: 20px; height: 20px; object-fit: contain; }
  .task-icon > span { display: flex; }
  .folder-toggle img { width: 16px; height: 16px; }
  .folder-toggle {
    width: 100%;
    height: 100%;
    padding: 0;
    border: none;
    color: inherit;
  }
  .folder-toggle:hover { color: var(--app-accent); }
  .entries { --timing-width: 206px; --actions-width: 76px; }
  &:lang(en) .entries { --actions-width: 130px; }
  .row-size, .row-count, .row-detail .error {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .row-count { max-width: 70px; }
  .row-size { width: 156px; text-align: end; }
  .row-detail {
    display: flex;
    align-items: center;
    gap: 8px;
    width: var(--timing-width);
  }
  /* Keep byte counts aligned when a transfer finishes. Failures can use the empty meter space. */
  article:not(:has(.meter)) .row-detail {
    width: calc(var(--timing-width) + var(--transfer-meter-width) + 10px);
  }
  .row-timing { width: 100%; }
  .row-timing > span { width: 88px; text-align: end; }
  .row-timing > span + span { flex: 1; }
  .row-detail .error { margin: 0; }
  .row-detail .error-count { flex: none; }
  .row-actions { justify-content: flex-end; min-width: var(--actions-width); }
  .row-actions .task-action {
    width: auto;
    padding-inline: 7px;
    color: var(--app-accent);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
  }
  .task-action[data-action="cancel"] { color: var(--app-danger-text); }
  .task-action > :first-child { display: none; }
  .row-actions:has(.task-action + .task-action) .record-delete:disabled { display: none; }

  @container transfers (max-width: 1080px) {
    .entries { --timing-width: 88px; }
    .row-timing > span + span, article:has(.meter) .error-count + .error { display: none; }
  }
  @container transfers (max-width: 950px) {
    .row-actions { min-width: 60px; }
    .row-actions .task-action { width: 28px; padding: 0; }
    .task-action > :first-child { display: inline-flex; }
    .task-action > .action-label, .row-count { display: none; }
  }
  @container transfers (max-width: 750px) {
    .row-size { display: none; }
    .metrics:not(:has(.row-timing, .error)) { display: none; }
    article:not(:has(.meter)) .row-detail { width: min(40cqi, 240px); }
  }
  @container transfers (max-width: 550px) {
    .task-info .metrics { display: none; }
  }
  @container transfers (max-width: 360px) {
    .task-heading .status-tag.semi-tag {
      width: 7px;
      height: 7px;
      padding: 0;
      overflow: hidden;
      color: transparent;
      background: var(--tone);
    }
    .row-actions { min-width: 0; }
    .row-actions .record-delete:disabled { display: none; }
  }
  .tree {
    margin-top: 9px;
    border-top: 1px solid var(--app-border);
    padding-top: 4px;
  }

  .tree-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 7px;
    min-height: 23px;
    border-radius: 4px;
    padding: 3px 5px;
  }

  .tree-left {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex: 1;
  }

  .tree-name {
    user-select: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }

  .tree-meta {
    font-size: 12px;
    color: var(--app-text-secondary);
    display: grid;
    grid-template-columns: 44px 72px;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    text-align: right;
  }

  .tree-more {
    margin-left: 13px;
    margin-top: 3px;
  }

  .expand-button {
    width: 24px;
    height: 24px;
  }

  .expand-placeholder {
    width: 24px;
    flex: none;
  }

  .tree-more .semi-button,
  .group-more > .semi-button {
    height: 24px;
    min-height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
  }

  @container transfers (max-width: 340px) {
    .tree-meta { grid-template-columns: auto; }
    .tree-meta span:first-child { display: none; }
  }
`;

const STATUS_LABEL = {
  queued: 'upload.status.queued',
  uploading: 'upload.status.uploading',
  success: 'upload.status.success',
  failed: 'upload.status.failed',
  canceled: 'upload.status.canceled',
  paused: 'upload.status.paused',
} satisfies Record<UploadTask['status'], MessageKey>;

const STATUS_TONE = {
  queued: 'quiet', uploading: 'running', success: 'completed', failed: 'failed', canceled: 'quiet', paused: 'paused',
} satisfies Record<UploadTask['status'], TaskTone>;

// Executor errors may contain local paths or a signed request URL. Only expose known reasons.
function uploadFailureDetail(error: UploadTask['error'], t: Translate) {
  if (error?.code === 'commit_unknown') return t('upload.unconfirmed');
  const message = error?.message ?? '';
  if (/timeout|timed out|ETIMEDOUT|连接超时|请求超时/i.test(message)) return t('upload.timeout');
  for (const key of ['upload.feedback.readFailed', 'upload.feedback.fileChanged', 'upload.feedback.streamUnsupported',
    'request.error.nameConflict', 'request.error.libraryLocked'] as const) {
    if (message === t(key)) return message;
  }
  const status = message.match(/\bHTTP (\d{3})\b/);
  return status ? t('upload.feedback.storageFailed', { status: status[0] }) : t('request.error.uploadFailed');
}

const TREE_CHILDREN_STEP = 20;
const UI_SYNC_THROTTLE_MS = 320;
const GROUP_RENDER_STEP = 40;
const GROUP_TREE_REFRESH_INTERVAL_MS = 1200;
const MAX_EXPANDED_GROUPS = 4;
const MAX_EXPANDED_TREE_NODES_PER_GROUP = 24;

interface UploadGroupStats {
  fileCount: number;
  unknownSize: boolean;
  totalBytes: number;
  uploadedBytes: number;
  queued: number;
  uploading: number;
  paused: number;
  failed: number;
  success: number;
  canceled: number;
  // 仅累加 status === 'uploading' 的 task speedBps；其他状态 speedBps 已在 state-machine 里被清零。
  speedBps: number;
}

interface UploadGroup extends UploadGroupStats {
  id: string;
  label: string;
  isFolder: boolean;
  taskIds: string[];
  firstFailure?: UploadTask;
}

interface GroupTreeNode {
  key: string;
  name: string;
  parentKey: string | null;
  kind: 'folder' | 'file';
  children: string[];
  fileCount: number;
  totalBytes: number;
}

interface GroupTreeData {
  rootChildren: string[];
  nodes: Map<string, GroupTreeNode>;
}

function normalizePath(value: string): string {
  return String(value || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .join('/');
}

function createEmptyStats(): UploadGroupStats {
  return {
    fileCount: 0,
    unknownSize: false,
    totalBytes: 0,
    uploadedBytes: 0,
    queued: 0,
    uploading: 0,
    paused: 0,
    failed: 0,
    success: 0,
    canceled: 0,
    speedBps: 0,
  };
}

function createEmptyTreeNodeStats(): Pick<GroupTreeNode, 'fileCount' | 'totalBytes'> {
  return {
    fileCount: 0,
    totalBytes: 0,
  };
}

function applyTaskStats(target: UploadGroupStats, task: UploadTask): void {
  target.fileCount += 1;
  target.totalBytes += Number(task.progress.totalBytes || 0);
  const unknown = task.meta.streaming && task.progress.totalBytes === 0;
  const liveStream = unknown && !isRemovableUploadTaskRecord(task);
  if (liveStream) target.unknownSize = true;
  if (!unknown || liveStream) target.uploadedBytes += Number(task.progress.uploadedBytes || 0);

  switch (task.status) {
    case 'queued':
      target.queued += 1;
      break;
    case 'uploading':
      target.uploading += 1;
      target.speedBps += Math.max(0, Number(task.progress.speedBps || 0));
      break;
    case 'paused':
      target.paused += 1;
      break;
    case 'failed':
      target.failed += 1;
      break;
    case 'success':
      target.success += 1;
      break;
    case 'canceled':
      target.canceled += 1;
      break;
    default:
      break;
  }
}

function getDominantStatus(stats: UploadGroupStats): UploadTask['status'] {
  if (stats.uploading > 0) return 'uploading';
  if (stats.queued > 0) return 'queued';
  if (stats.paused > 0) return 'paused';
  if (stats.failed > 0) return 'failed';
  if (stats.success > 0) return 'success';
  return 'canceled';
}

function getProgressPercent(stats: UploadGroupStats): number {
  const total = Math.max(0, Number(stats.totalBytes || 0));
  if (total <= 0) {
    return stats.success > 0 ? 100 : 0;
  }
  const uploaded = Math.max(0, Math.min(total, Number(stats.uploadedBytes || 0)));
  return Number(((uploaded / total) * 100).toFixed(1));
}

// 组内 ETA：剩余字节 / 当前合计速率。无上传中 task 或 speedBps 为 0 返回 null。
function getGroupEtaSeconds(stats: UploadGroupStats): number | null {
  if (stats.uploading <= 0 || stats.speedBps <= 0) return null;
  const remaining = Math.max(0, Number(stats.totalBytes || 0) - Number(stats.uploadedBytes || 0));
  if (remaining <= 0) return null;
  return Math.ceil(remaining / stats.speedBps);
}

function isRemovableUploadTaskRecord(task: UploadTask): boolean {
  return task.status === 'success' || task.status === 'failed' || task.status === 'canceled';
}

function getTaskRelativePath(task: UploadTask): string {
  return normalizePath(task.meta.relativePath || task.meta.fileName || '');
}

function buildGroupFromTask(task: UploadTask): { id: string; label: string; isFolder: boolean } {
  const relativePath = getTaskRelativePath(task);
  const segments = relativePath.split('/').filter(Boolean);
  const topName = segments[0] || task.meta.fileName;
  const folderGroupId = String(task.meta.folderGroupId || '').trim();
  const groupId = folderGroupId || `library-${task.meta.libraryId}:${topName}`;
  return {
    id: groupId,
    label: topName,
    isFolder: segments.length > 1,
  };
}

const sortNames = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'base' }).compare;

function buildUploadGroups(tasks: UploadTask[]): UploadGroup[] {
  const groupMap = new Map<string, UploadGroup>();

  tasks.forEach((task) => {
    const groupInfo = buildGroupFromTask(task);
    const group: UploadGroup = groupMap.get(groupInfo.id) || {
      id: groupInfo.id,
      label: groupInfo.label,
      isFolder: groupInfo.isFolder,
      taskIds: [],
      ...createEmptyStats(),
    };

    group.taskIds.push(task.id);
    if (task.status === 'failed') group.firstFailure ??= task;
    group.isFolder = group.isFolder || groupInfo.isFolder;
    applyTaskStats(group, task);
    groupMap.set(group.id, group);
  });

  // getTasks 按入队顺序返回。Map 保留分组首次出现的位置，进度变化和后续分块都不会移动已有分组。
  return Array.from(groupMap.values()).reverse();
}

function buildGroupTree(group: UploadGroup, taskMap: Map<string, UploadTask>): GroupTreeData {
  const nodes = new Map<string, GroupTreeNode>();
  const rootChildren = new Set<string>();

  const ensureNode = (
    key: string,
    name: string,
    kind: 'folder' | 'file',
    parentKey: string | null,
  ): GroupTreeNode => {
    const existing = nodes.get(key);
    if (existing) {
      return existing;
    }
    const created: GroupTreeNode = {
      key,
      name,
      kind,
      parentKey,
      children: [],
      ...createEmptyTreeNodeStats(),
    };
    nodes.set(key, created);
    return created;
  };

  group.taskIds.forEach((taskId) => {
    const task = taskMap.get(taskId);
    if (!task) return;

    const normalized = getTaskRelativePath(task);
    let segments = normalized.split('/').filter(Boolean);

    if (group.isFolder && segments[0] === group.label) {
      segments = segments.slice(1);
    }
    if (segments.length === 0) {
      segments = [task.meta.fileName || 'unknown'];
    }

    let parentKey: string | null = null;
    segments.forEach((segment, index) => {
      const isLeaf = index === segments.length - 1;
      const currentKey = parentKey ? `${parentKey}/${segment}` : segment;
      const node = ensureNode(currentKey, segment, isLeaf ? 'file' : 'folder', parentKey);
      node.fileCount += 1;
      node.totalBytes += Number(task.progress.totalBytes || 0);

      if (parentKey) {
        const parentNode = nodes.get(parentKey);
        // 回退文件名可能含斜杠，使同一个键先出现在根层，后来才挂到子目录。
        if (parentNode && (node.fileCount === 1
          || (node.parentKey !== parentKey && !parentNode.children.includes(currentKey)))) {
          parentNode.children.push(currentKey);
        }
      } else {
        rootChildren.add(currentKey);
      }

      parentKey = currentKey;
    });
  });

  return {
    rootChildren: Array.from(rootChildren),
    nodes,
  };
}

function getNodeChildren(tree: GroupTreeData, parentKey: string | null): string[] {
  const keys = parentKey ? (tree.nodes.get(parentKey)?.children || []) : tree.rootChildren;
  return [...keys].sort((a, b) => {
    const nodeA = tree.nodes.get(a);
    const nodeB = tree.nodes.get(b);
    if (!nodeA || !nodeB) return a.localeCompare(b);
    if (nodeA.kind !== nodeB.kind) {
      return nodeA.kind === 'folder' ? -1 : 1;
    }
    return sortNames(nodeA.name, nodeB.name);
  });
}

interface GroupTreeViewProps {
  group: UploadGroup;
  taskMap: Map<string, UploadTask>;
  expandedKeys: string[];
  onToggleKey: (nodeKey: string) => void;
}

const GroupTreeView: React.FC<GroupTreeViewProps> = ({ group, taskMap, expandedKeys, onToggleKey }) => {
  const { locale, t } = useI18n();
  const structureKey = `${group.id}|${group.taskIds.length}|${group.taskIds[0] || ''}|${group.taskIds[group.taskIds.length - 1] || ''}`;
  const hasActiveFlow = group.uploading > 0 || group.queued > 0;
  const [effectiveStructureKey, setEffectiveStructureKey] = useState(structureKey);

  useEffect(() => {
    if (!hasActiveFlow) {
      setEffectiveStructureKey(structureKey);
      return;
    }
    const timer = window.setTimeout(() => {
      setEffectiveStructureKey(structureKey);
    }, GROUP_TREE_REFRESH_INTERVAL_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [hasActiveFlow, structureKey]);

  const treeCacheRef = useRef<{ key: string; tree: GroupTreeData } | null>(null);
  const tree = useMemo(() => {
    const cached = treeCacheRef.current;
    if (cached && cached.key === effectiveStructureKey) {
      return cached.tree;
    }
    const built = buildGroupTree(group, taskMap);
    treeCacheRef.current = { key: effectiveStructureKey, tree: built };
    return built;
  }, [effectiveStructureKey, group, taskMap]);
  const [visibleChildrenCount, setVisibleChildrenCount] = useState<Record<string, number>>({});

  useEffect(() => {
    setVisibleChildrenCount({});
  }, [effectiveStructureKey]);

  const getVisibleLimit = (nodeKey: string) => visibleChildrenCount[nodeKey] || TREE_CHILDREN_STEP;

  const renderNode = (nodeKey: string, depth: number): React.ReactNode => {
    const node = tree.nodes.get(nodeKey);
    if (!node) return null;

    const isFolder = node.kind === 'folder';
    const expanded = isFolder ? expandedKeys.includes(node.key) : false;
    const childKeys = expanded ? getNodeChildren(tree, node.key) : [];
    const visibleLimit = getVisibleLimit(node.key);
    const visibleChildren = childKeys.slice(0, visibleLimit);
    const hasMoreChildren = childKeys.length > visibleLimit;

    return (
      <React.Fragment key={node.key}>
        <div className="tree-row" style={{ paddingLeft: `min(25%, ${depth * 12 + 4}px)` }}>
          <div className="tree-left">
            {isFolder ? (
              <button
                type="button"
                className="icon-button expand-button"
                aria-label={node.name}
                aria-expanded={expanded}
                onClick={() => onToggleKey(node.key)}
              >
                <OutlineIcon name={expanded ? 'chevron-down' : 'chevron-right'} />
              </button>
            ) : (
              <span className="expand-placeholder" />
            )}
            <OutlineIcon name={isFolder ? (expanded ? 'folder-open' : 'folder') : 'file-generic'} />
            <span className="tree-name" title={node.name}>{node.name}</span>
          </div>

          <div className="tree-meta">
            <span>{t('upload.itemCount', { count: node.fileCount })}</span>
            <span>{uploadManager.formatSize(node.totalBytes, locale)}</span>
          </div>
        </div>

        {isFolder && expanded && (
          <>
            {visibleChildren.map((childKey) => renderNode(childKey, depth + 1))}
            {hasMoreChildren && (
              <div className="tree-more" style={{ paddingLeft: `min(25%, ${(depth + 1) * 12 + 5}px)` }}>
                <Button
                  size="small"
                  theme="borderless"
                  onClick={() => {
                    setVisibleChildrenCount((prev) => ({
                      ...prev,
                      [node.key]: (prev[node.key] || TREE_CHILDREN_STEP) + TREE_CHILDREN_STEP,
                    }));
                  }}
                >
                  {t('upload.treeMore', { count: childKeys.length - visibleLimit })}
                </Button>
              </div>
            )}
          </>
        )}
      </React.Fragment>
    );
  };

  const rootChildren = getNodeChildren(tree, null);
  if (rootChildren.length === 0) {
    return <Empty image={null} description={t('upload.treeEmpty')} style={{ padding: '11px 0' }} />;
  }

  return <>{rootChildren.map((nodeKey) => renderNode(nodeKey, 0))}</>;
};

const UploadCenterBody: React.FC = () => {
  const { locale, t } = useI18n();
  const [tasks, setTasks] = useState<UploadTask[]>(() => uploadManager.getTasks());
  const [summary, setSummary] = useState<UploadTaskSummary>(() => uploadManager.getSummary());
  const [expandedGroupIds, setExpandedGroupIds] = useState<string[]>([]);
  const [expandedTreeKeysByGroup, setExpandedTreeKeysByGroup] = useState<Record<string, string[]>>({});
  const [visibleGroupCount, setVisibleGroupCount] = useState<number>(GROUP_RENDER_STEP);
  const expandedGroupIdsRef = useRef<string[]>([]);
  const expandedTreeKeysByGroupRef = useRef<Record<string, string[]>>({});
  const treeExpandLimitNoticeAtRef = useRef<number>(0);
  const groupExpandLimitNoticeAtRef = useRef<number>(0);

  useEffect(() => {
    let timer: number | null = null;

    const sync = () => {
      setTasks(uploadManager.getTasks());
      setSummary(uploadManager.getSummary());
    };

    const scheduleSync = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        sync();
      }, UI_SYNC_THROTTLE_MS);
    };

    sync();
    const unsubscribe = uploadManager.subscribe(() => {
      scheduleSync();
    });

    return () => {
      unsubscribe();
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  useEffect(() => {
    expandedGroupIdsRef.current = expandedGroupIds;
  }, [expandedGroupIds]);

  useEffect(() => {
    expandedTreeKeysByGroupRef.current = expandedTreeKeysByGroup;
  }, [expandedTreeKeysByGroup]);

  const taskMap = useMemo(() => new Map(tasks.map(task => [task.id, task])), [tasks]);
  const groups = useMemo(() => buildUploadGroups(tasks), [tasks]);
  const removableRecordCount = useMemo(
    () => tasks.filter(isRemovableUploadTaskRecord).length,
    [tasks],
  );
  const visibleGroups = useMemo(
    () => groups.slice(0, visibleGroupCount),
    [groups, visibleGroupCount],
  );

  useEffect(() => {
    if (groups.length <= GROUP_RENDER_STEP) {
      setVisibleGroupCount(GROUP_RENDER_STEP);
      return;
    }
    if (visibleGroupCount > groups.length) {
      setVisibleGroupCount(Math.max(GROUP_RENDER_STEP, groups.length));
    }
  }, [groups.length, visibleGroupCount]);

  const toggleGroup = (groupId: string) => {
    const previous = expandedGroupIdsRef.current;
    let next = previous.includes(groupId)
      ? previous.filter(id => id !== groupId)
      : [...previous, groupId];
    let hitLimit = false;

    if (next.length > MAX_EXPANDED_GROUPS) {
      next = next.slice(next.length - MAX_EXPANDED_GROUPS);
      hitLimit = true;
    }

    expandedGroupIdsRef.current = next;
    setExpandedGroupIds(next);

    if (hitLimit) {
      const now = Date.now();
      if (now - groupExpandLimitNoticeAtRef.current > 2000) {
        groupExpandLimitNoticeAtRef.current = now;
        Toast.info(t('upload.maxGroups', { count: MAX_EXPANDED_GROUPS }));
      }
    }
  };

  const handleToggleTreeNode = (groupId: string, nodeKey: string) => {
    const previous = expandedTreeKeysByGroupRef.current;
    const keys = previous[groupId] || [];
    let nextKeys = keys.includes(nodeKey)
      ? keys.filter(key => key !== nodeKey)
      : [...keys, nodeKey];
    let hitLimit = false;

    if (nextKeys.length > MAX_EXPANDED_TREE_NODES_PER_GROUP) {
      nextKeys = nextKeys.slice(nextKeys.length - MAX_EXPANDED_TREE_NODES_PER_GROUP);
      hitLimit = true;
    }

    const next = {
      ...previous,
      [groupId]: nextKeys,
    };
    expandedTreeKeysByGroupRef.current = next;
    setExpandedTreeKeysByGroup(next);

    if (hitLimit) {
      const now = Date.now();
      if (now - treeExpandLimitNoticeAtRef.current > 2000) {
        treeExpandLimitNoticeAtRef.current = now;
        Toast.info(t('upload.maxFolders', { count: MAX_EXPANDED_TREE_NODES_PER_GROUP }));
      }
    }
  };

  const handleCancelGroup = (group: UploadGroup) => {
    let canceledCount = 0;
    group.taskIds.forEach((taskId) => {
      const task = taskMap.get(taskId);
      if (!task) return;
      if (task.status === 'queued' || task.status === 'uploading' || task.status === 'paused') {
        if (uploadManager.cancelTask(taskId)) {
          canceledCount += 1;
        }
      }
    });

    if (canceledCount === 0) {
      Toast.warning(t('upload.cancelUnavailable'));
      return;
    }
    Toast.info(t('upload.canceledCount', { count: canceledCount }));
  };

  const handleRetryGroup = (group: UploadGroup) => {
    let retriedCount = 0;
    group.taskIds.forEach((taskId) => {
      const task = taskMap.get(taskId);
      if (!task || task.status !== 'failed') return;
      const retried = uploadManager.retryTask(taskId);
      if (retried) {
        retriedCount += 1;
      }
    });

    if (retriedCount === 0) {
      Toast.warning(t('upload.retryUnavailable'));
      return;
    }
    Toast.info(t('upload.retriedCount', { count: retriedCount }));
  };

  const handleRemoveGroupRecords = (group: UploadGroup) => {
    const activeCount = group.queued + group.uploading + group.paused;
    if (activeCount > 0) {
      Toast.warning(t('upload.recordsActive'));
      return;
    }

    const removedCount = uploadManager.clearTaskRecords(group.taskIds);
    if (removedCount === 0) {
      Toast.warning(t('upload.groupClearUnavailable'));
      return;
    }

    expandedGroupIdsRef.current = expandedGroupIdsRef.current.filter(id => id !== group.id);
    setExpandedGroupIds(expandedGroupIdsRef.current);
    setExpandedTreeKeysByGroup((prev) => {
      const next = { ...prev };
      delete next[group.id];
      expandedTreeKeysByGroupRef.current = next;
      return next;
    });
    Toast.success(t('upload.clearedCount', { count: removedCount }));
  };

  const handleClearRecords = () => {
    const removedCount = uploadManager.clearTaskRecords();
    if (removedCount === 0) {
      Toast.warning(t('upload.clearUnavailable'));
      return;
    }

    expandedGroupIdsRef.current = [];
    expandedTreeKeysByGroupRef.current = {};
    setExpandedGroupIds([]);
    setExpandedTreeKeysByGroup({});
    Toast.success(t('upload.clearedCount', { count: removedCount }));
  };

  if (!groups.length) return <TransferPlaceholder icon="empty" text={t('upload.empty')} />;
  return (
    <Body lang={locale}>
      <TransferList singleLine total={summary.total} counts={[
        ['running', t('upload.status.uploading'), summary.uploading],
        ['quiet', t('upload.queued'), summary.queued],
        ['paused', t('upload.status.paused'), summary.paused],
        ['completed', t('upload.status.success'), summary.success],
        ['failed', t('upload.status.failed'), summary.failed],
        ['quiet', t('upload.status.canceled'), summary.canceled],
      ]} actions={
        <button type="button" title={t('upload.clearRecords')} aria-label={t('upload.clearRecords')}
          className="icon-button record-delete" disabled={removableRecordCount === 0} onClick={handleClearRecords}>
          <OutlineIcon name="trash-stack" variant="rounded" inheritColor />
        </button>
      }>
        {visibleGroups.map((group) => {
          const status = getDominantStatus(group);
          const expanded = expandedGroupIds.includes(group.id);
          const activeCount = group.queued + group.uploading + group.paused;
          const hasProgress = activeCount > 0 && !group.unknownSize;
          const percent = getProgressPercent(group);
          const totalSize = uploadManager.formatSize(group.totalBytes, locale);
          const uploaded = uploadManager.formatSize(group.uploadedBytes, locale);
          const sizeLabel = group.unknownSize ? uploaded
            : hasProgress || (group.uploadedBytes > 0 && group.uploadedBytes < group.totalBytes)
              ? `${uploaded} / ${totalSize}` : totalSize;
          const speed = formatRate(group.speedBps, locale);
          const eta = group.unknownSize ? null : formatETA(getGroupEtaSeconds(group));
          const removableCount = group.success + group.failed + group.canceled;
          const removeDisabled = activeCount > 0 || removableCount === 0;
          const failure = group.firstFailure;
          const fileName = failure && (group.isFolder || group.fileCount > 1) ? getTaskRelativePath(failure) : null;
          const reason = failure && uploadFailureDetail(failure.error, t);
          const error = fileName && reason ? t('request.error.uploadItemFailed', { fileName, detail: reason }) : reason;
          const count = group.isFolder || group.fileCount > 1 ? t('upload.itemCount', { count: group.fileCount }) : null;
          const failedCount = group.failed > 0 && group.fileCount > 1 ? t('upload.feedback.failedCount', { count: group.failed }) : null;
          const remaining = eta && t('upload.eta', { eta });
          const label = t(STATUS_LABEL[status]);
          const details = [group.label, label, count, sizeLabel, speed, remaining, failedCount, error].filter(Boolean).join(' · ');
          return (
            <TransferRow key={group.id} name={group.label} tone={STATUS_TONE[status]} label={label} details={details}
              icon={group.isFolder ? (
                <button type="button" className="icon-button folder-toggle" aria-label={group.label}
                  aria-expanded={expanded} onClick={() => toggleGroup(group.id)}>
                  <OutlineIcon name={expanded ? 'chevron-down' : 'chevron-right'} inheritColor />
                  {getDirectoryBuiltInIcon(undefined, undefined, expanded)}
                </button>
              ) : <span aria-hidden="true">{getFileNodeIcon(splitFileBaseNameAndExt(group.label).ext, group.label)}</span>}
              metrics={<>
                {count && <span className="row-count">{count}</span>}
                <span className="row-size" title={sizeLabel}>{sizeLabel}</span>
                <div className="row-detail">
                  {failedCount && <span className="error-count">{failedCount}</span>}
                  {error ? <span className="error" title={error}>{error}</span> : speed && <div className="row-timing">
                    <span>{speed}</span>
                    {remaining && <span>{remaining}</span>}
                  </div>}
                </div>
              </>}
              progress={hasProgress ? { value: percent, precision: 1, label: t('upload.progress', { name: group.label }) } : undefined}
              actions={<>
                {activeCount > 0 && <button type="button" className="icon-button task-action" data-action="cancel"
                  title={t('upload.cancel')} aria-label={t('upload.cancel')} onClick={() => handleCancelGroup(group)}>
                  <OutlineIcon name="circle-x" inheritColor />
                  <span className="action-label">{t('upload.cancel')}</span>
                </button>}
                {group.failed > 0 && group.taskIds.some(id => taskMap.get(id)?.error?.retriable) && (
                  <button type="button" className="icon-button task-action" data-action="retry"
                    title={t('upload.retry')} aria-label={t('upload.retry')} onClick={() => handleRetryGroup(group)}>
                    <OutlineIcon name="refresh" inheritColor />
                    <span className="action-label">{t('upload.retry')}</span>
                  </button>
                )}
                <button type="button" title={t('upload.removeRecord')} aria-label={t('upload.removeRecord')}
                  className="icon-button record-delete" disabled={removeDisabled} onClick={() => handleRemoveGroupRecords(group)}>
                  <OutlineIcon name="trash" variant="rounded" inheritColor />
                </button>
              </>}
            >
              {group.isFolder && expanded && (
                <div className="tree">
                  <GroupTreeView group={group} taskMap={taskMap} expandedKeys={expandedTreeKeysByGroup[group.id] || []}
                    onToggleKey={(nodeKey) => handleToggleTreeNode(group.id, nodeKey)} />
                </div>
              )}
            </TransferRow>
          );
        })}
        {groups.length > visibleGroupCount && (
          <div className="group-more">
            <Button
              theme="borderless"
              onClick={() => {
                setVisibleGroupCount(prev => Math.min(prev + GROUP_RENDER_STEP, groups.length));
              }}
            >
              {t('upload.groupsMore', { count: groups.length - visibleGroupCount })}
            </Button>
          </div>
        )}
      </TransferList>
    </Body>
  );
};

export default UploadCenterBody;
