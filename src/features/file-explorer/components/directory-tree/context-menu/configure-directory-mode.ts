import { Toast } from '@douyinfe/semi-ui';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { DirectoryMenuIcon } from '@/shared/directory-menu';
import { getTranslator, type Translate } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';
import type { Node } from '../../../hooks/use-repository-tree/types';
import { batchSetArchiveChildrenBuiltInType, updateNodeConfig } from '../../../services/file.api';
import { resolveNodeType } from '../utils/tree-node';
import { BUILT_IN_TYPE_LABELS, FILE_BUILT_IN_TYPES, parseSetBuiltInTypeAction } from './directory-mode-actions';

const t: Translate = (key, values) => getTranslator(getCurrentAppLanguage())(key, values);
const currentType = (node: Node) => String(node.builtInType || 'DEF').toUpperCase();

type Mode = { builtInType: DirectoryMenuIcon; archiveMode?: never } | { builtInType: string; archiveMode: 0 | 1 };

interface ModeChange {
  node: Node;
  nodes: readonly Node[];
  mode: Mode;
}

export function resolveNodeMode(action: string, node: Node | null, selection?: Node[]): ModeChange | undefined {
  if (!node) return;
  const builtInType = parseSetBuiltInTypeAction(action);
  if (builtInType) return { mode: { builtInType }, nodes: selection ?? [node], node };
  if (action === 'archive-mode-on' || action === 'archive-mode-off') {
    const mode: Mode = { builtInType: currentType(node), archiveMode: action === 'archive-mode-on' ? 1 : 0 };
    return { mode, nodes: [node], node };
  }
}

// 类型设置逐个写入显式选区。归档开关只写入右键所在目录，即使再次选择当前值。
export async function applyNodeMode(
  change: ModeChange,
  libraryId: number,
  isCurrent: () => boolean,
  onConfigured: (target: Node, mode: Mode) => void,
) {
  const { mode, nodes, node } = change;
  const { builtInType, archiveMode } = mode;
  if (archiveMode === 1 && builtInType === 'DEF') {
    Toast.warning(t('files.feedback.typeRequired'));
    return;
  }
  if (archiveMode === undefined && !FILE_BUILT_IN_TYPES.includes(builtInType)
    && nodes.some(target => resolveNodeType(target) !== 'dir')) {
    Toast.warning(t('files.feedback.typeFolderOnly', { type: t(BUILT_IN_TYPE_LABELS[builtInType]) }));
    return;
  }

  let failed = 0;
  let changed = false;
  let lastError: unknown;
  for (const target of nodes) {
    if (!isCurrent()) return;
    if (archiveMode === undefined && currentType(target) === builtInType
      && (builtInType !== 'DEF' || Number(target.archiveMode ?? 0) === 0)) continue;
    try {
      await updateNodeConfig({ libraryId, id: target.id, ...mode });
      if (!isCurrent()) return;
      onConfigured(target, { ...mode });
      changed = true;
    } catch (error) {
      if (archiveMode !== undefined) {
        runtimeLogger.error('设置归档模式失败:', error);
        Toast.error(localizeApiError(error, t, t('files.feedback.archiveFailed')));
        return;
      }
      failed++;
      lastError = error;
      runtimeLogger.error('设置内置类型失败:', error);
    }
  }
  if (archiveMode !== undefined) {
    Toast.success(t(archiveMode === 1 ? 'files.feedback.archiveEnabled' : 'files.feedback.archiveDisabled'));
    return;
  }
  if (!isCurrent() || (!changed && !failed)) return;
  if (failed === nodes.length) {
    Toast.error(localizeApiError(lastError, t, t('files.feedback.typeFailed')));
  } else if (failed > 0) {
    Toast.warning(t('files.feedback.typePartial', { completed: nodes.length - failed, failed }));
  } else if (nodes.length > 1) {
    Toast.success(t('files.feedback.selectionTypeSet', { type: t(BUILT_IN_TYPE_LABELS[builtInType]), count: nodes.length }));
  } else if (builtInType === 'DEF') {
    Toast.success(t(Number(node.archiveMode) === 1 ? 'files.feedback.typeResetAndArchiveDisabled' : 'files.feedback.typeReset'));
  } else {
    Toast.success(t('files.feedback.typeChanged', { type: t(BUILT_IN_TYPE_LABELS[builtInType]) }));
  }
}

// 批量设置由服务端处理所有直属子目录。客户端只收起菜单快照中已有的目录。
export async function configureArchiveChildren(
  node: Node | null,
  libraryId: number,
  isCurrent: () => boolean,
  onConfigured: (children: Node[], updatedCount: number) => Promise<unknown> | void,
) {
  if (!node || String(node.type) === 'file') {
    Toast.warning(t('files.feedback.batchTypeFoldersOnly'));
    return;
  }
  if (Number(node.archiveMode) !== 1 || currentType(node) === 'DEF') {
    Toast.warning(t('files.feedback.batchTypeArchiveRequired'));
    return;
  }
  try {
    const result = await batchSetArchiveChildrenBuiltInType(Number(node.id), libraryId);
    if (!isCurrent()) return;
    const children = Array.isArray(node.children) ? node.children : [];
    const refresh = onConfigured(children.filter(child => child?.key && String(child.type) !== 'file'
      && (String(child.type).toLowerCase() === 'dir' || child.isLeaf !== true)), result.updatedCount);
    if (refresh) await refresh;
    Toast.success(t('files.feedback.batchTypeSucceeded', { total: result.dirChildren, updated: result.updatedCount }));
  } catch (error) {
    runtimeLogger.error('批量设置内置类型失败:', error);
    Toast.error(localizeApiError(error, t, t('files.feedback.batchTypeFailed')));
  }
}
