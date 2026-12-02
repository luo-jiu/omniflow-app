import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import { DIRECTORY_MENU_FOLDER_ICONS } from '@/shared/directory-menu';
import { BUILT_IN_TYPE_LABELS } from '../components/directory-tree/context-menu/directory-mode-actions';
import { propertyMessage } from './node-property-text';
import { useCallback } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import {
  fetchNodeDetailById,
  type NodeDetailDTO,
} from '@/features/file-explorer/services/file.api';
import { getNodeBucketUsage } from '../services/node-storage.api';
import { openOverlay, openOverlaySession } from '@/service/overlay/overlay.api';
import type { NodePropertiesOverlayProps, NodePropertiesOverlaySection, NodePropertyText } from '@/service/overlay/types';
import { buildFileFullName } from '@/utils/fileTreeSettings';
import { runtimeLogger } from '@/utils/runtimeLogger';
import {
  resolveFolderStatisticsValues,
  type FolderStatistics,
} from './node-properties-statistics';

interface UseNodePropertiesOverlayParams {
  libraryId: number | null;
  rootNodeId?: number | null;
}

interface ShowNodePropertiesNode {
  data?: {
    fileSize?: number;
    mimeType?: string;
    rawExt?: string;
    rawName?: string;
  };
  ext?: string;
  fileSize?: number;
  id?: number;
  label?: string;
  mimeType?: string;
  name?: string;
  archiveMode?: number;
  builtInType?: string;
}

function builtInTypeText(value: unknown): NodePropertyText {
  const normalized = String(value || 'DEF').trim().toUpperCase();
  const type = DIRECTORY_MENU_FOLDER_ICONS.find(candidate => candidate === normalized);
  return type && type !== 'DEF' ? propertyMessage(BUILT_IN_TYPE_LABELS[type]) : '-';
}

function getNodeFullName(params: {
  baseName: string;
  ext?: string | null;
  isFile: boolean;
}): string {
  const normalizedExt = String(params.ext || '').replace(/^\./, '');
  return params.isFile ? buildFileFullName(params.baseName, normalizedExt) : params.baseName;
}

export function useNodePropertiesOverlay({
  libraryId,
  rootNodeId = null,
}: UseNodePropertiesOverlayParams) {
  const buildAncestorDetailPathByNodeId = useCallback(async (
    targetNodeId: number,
    targetDetail?: NodeDetailDTO,
  ): Promise<NodeDetailDTO[]> => {
    if (!Number.isFinite(Number(libraryId)) || Number(libraryId) <= 0) {
      throw new Error('当前库参数异常');
    }

    const path: NodeDetailDTO[] = [];
    const visited = new Set<number>();
    let currentId = Number(targetNodeId);

    while (Number.isFinite(currentId) && currentId > 0 && !visited.has(currentId)) {
      visited.add(currentId);
      let detail: NodeDetailDTO;
      if (targetDetail && currentId === Number(targetDetail.id)) {
        detail = targetDetail;
      } else {
        detail = await fetchNodeDetailById(currentId);
      }
      const detailLibraryId = Number(detail.libraryId);
      if (detailLibraryId !== Number(libraryId)) {
        throw new Error('节点不在当前资料库中');
      }
      path.push(detail);

      const parentId = Number(detail.parentId || 0);
      if (!(Number.isFinite(parentId) && parentId > 0) || parentId === currentId) {
        break;
      }
      currentId = parentId;
    }

    return path.reverse();
  }, [libraryId]);

  const buildNodePropertiesOverlayProps = useCallback((params: {
    detail: NodeDetailDTO;
    folderStatistics?: FolderStatistics;
    node: ShowNodePropertiesNode;
    pathDetails: NodeDetailDTO[];
  }): NodePropertiesOverlayProps => {
    const { detail, folderStatistics, node, pathDetails } = params;
    const isFile = detail.type === 'file';
    const baseName = String(detail.name || node?.data?.rawName || node?.label || node?.name || '');
    const ext = String(detail.ext ?? node?.data?.rawExt ?? node?.ext ?? '').replace(/^\./, '');
    const fullName = getNodeFullName({ isFile, baseName, ext });
    const builtInTypeLabel = builtInTypeText(detail.builtInType ?? node?.builtInType);
    const archiveModeLabel = Number(detail.archiveMode ?? node?.archiveMode ?? 0) === 1 ? propertyMessage('files.menu.modeOn') : '-';
    const mimeType = String(detail.mimeType || node?.data?.mimeType || node?.mimeType || '').trim();
    const unrecorded = propertyMessage('files.properties.notRecorded');
    const viewMetaState = detail.viewMeta ? propertyMessage('files.properties.recorded') : unrecorded;
    const storageProvider = String(detail.storageProvider || '').trim();
    const storageProviderLabel = String(detail.storageProviderLabel || '').trim();
    const storageProviderType = String(detail.storageProviderType || '').trim();
    const storageEndpoint = String(detail.storageEndpoint || '').trim();
    const storageBucket = detail.storageBucketInferred ? '' : String(detail.storageBucket || '').trim();
    const storageKey = String(detail.storageKey || '').trim();
    const storageProviderDisplay = storageProviderLabel && storageProvider && storageProviderLabel !== storageProvider
      ? propertyMessage('monitor.workspace.providerTitle', { label: storageProviderLabel, provider: storageProvider })
      : storageProviderLabel || storageProvider || unrecorded;

    const hasStorage = Boolean(storageProvider || storageProviderLabel || storageBucket || storageEndpoint || storageKey || storageProviderType);
    const folderStatisticsValues = resolveFolderStatisticsValues(folderStatistics);

    const renderPathName = (item: NodeDetailDTO): string => {
      const itemBaseName = String(item.name || '').trim();
      const itemParentId = Number(item.parentId || 0);
      if (Number(item.id) === Number(rootNodeId) || !(Number.isFinite(itemParentId) && itemParentId > 0)) {
        return '';
      }
      return getNodeFullName({
        isFile: item.type === 'file',
        baseName: itemBaseName || '根目录',
        ext: item.ext,
      });
    };

    const pathSegments = pathDetails
      .filter((item) => Number(item.id) !== Number(detail.id))
      .map(renderPathName)
      .filter(Boolean);
    const path = pathSegments.length > 0 ? `/ ${pathSegments.join(' / ')}` : '/';
    const parentDetail = pathDetails.length > 1
      ? pathDetails[pathDetails.length - 2]
      : null;
    const createdAt: NodePropertyText = { kind: 'date', value: String(detail.createdAt ?? '') };
    const updatedAt: NodePropertyText = { kind: 'date', value: String(detail.updatedAt ?? '') };

    const sections: NodePropertiesOverlaySection[] = isFile
      ? [
        {
          title: propertyMessage('files.properties.general'),
          items: [
            { label: propertyMessage('files.properties.location'), value: path },
            { label: propertyMessage('files.properties.itemType'), value: propertyMessage('tags.results.file') },
            { label: propertyMessage('files.properties.size'), value: detail.fileSize == null || String(detail.fileSize) === ''
              ? unrecorded : { kind: 'bytes', value: Number(detail.fileSize) } },
            { label: propertyMessage('files.properties.extension'), value: ext || '-' },
            { label: propertyMessage('files.properties.mime'), value: mimeType || '-' },
            { label: propertyMessage('files.properties.created'), value: createdAt },
            { label: propertyMessage('files.properties.modified'), value: updatedAt },
          ],
        },
        {
          title: propertyMessage('files.properties.storage'),
          message: hasStorage ? undefined : propertyMessage('files.properties.noStorage'),
          items: hasStorage ? [
            { label: propertyMessage('files.properties.service'), value: storageProviderDisplay },
            { label: propertyMessage('storage.column.bucket'), value: storageBucket || unrecorded },
            { label: propertyMessage('files.properties.serviceType'), value: storageProviderType || unrecorded },
            { label: propertyMessage('files.properties.endpoint'), value: storageEndpoint || unrecorded },
            { label: propertyMessage('files.properties.objectKey'), value: storageKey || unrecorded },
          ] : [],
        },
        {
          title: propertyMessage('files.properties.viewAndMode'),
          items: [
            { label: propertyMessage('files.menu.builtInType'), value: builtInTypeLabel },
            { label: propertyMessage('files.properties.archiveType'), value: archiveModeLabel },
            { label: propertyMessage('files.properties.viewConfig'), value: viewMetaState },
          ],
        },
      ]
      : [
        {
          title: propertyMessage('files.properties.general'),
          items: [
            { label: propertyMessage('files.properties.location'), value: path },
            { label: propertyMessage('files.properties.itemType'), value: propertyMessage('tags.results.folder') },
            { label: propertyMessage('files.properties.size'), value: folderStatisticsValues.size },
            { label: propertyMessage('files.properties.fileCount'), value: folderStatisticsValues.count },
            { label: propertyMessage('files.properties.created'), value: createdAt },
            { label: propertyMessage('files.properties.modified'), value: updatedAt },
          ],
        },
        folderStatisticsValues.distribution,
        {
          title: propertyMessage('files.properties.viewAndMode'),
          items: [
            { label: propertyMessage('files.menu.builtInType'), value: builtInTypeLabel },
            { label: propertyMessage('files.properties.archiveType'), value: archiveModeLabel },
            { label: propertyMessage('files.properties.viewConfig'), value: viewMetaState },
          ],
        },
      ];

    return {
      fullName: fullName || '-',
      icon: {
        archiveMode: Number(detail.archiveMode ?? node?.archiveMode ?? 0) === 1 ? 1 : 0,
        builtInType: String(detail.builtInType ?? node?.builtInType ?? 'DEF'),
        ext,
        fileName: fullName || baseName,
        mimeType,
        nodeType: isFile ? 'file' : 'dir',
        parentArchiveMode: Number(parentDetail?.archiveMode ?? 0) === 1 ? 1 : 0,
        parentBuiltInType: String(parentDetail?.builtInType ?? 'DEF'),
      },
      sections,
      title: propertyMessage(isFile ? 'files.properties.fileTitle' : 'files.properties.folderTitle'),
    };
  }, [rootNodeId]);

  const showNodeProperties = useCallback(async (node: ShowNodePropertiesNode) => {
    const nodeId = Number(node?.id);
    if (!Number.isFinite(nodeId) || nodeId <= 0) {
      Toast.warning(getTranslator(getCurrentAppLanguage())('files.properties.unavailable'));
      return;
    }
    if (!Number.isFinite(Number(libraryId)) || Number(libraryId) <= 0) {
      Toast.error(getTranslator(getCurrentAppLanguage())('files.properties.libraryInvalid'));
      return;
    }

    try {
      const detail = await fetchNodeDetailById(nodeId);
      const pathDetails = await buildAncestorDetailPathByNodeId(nodeId, detail);

      if (detail.type === 'dir') {
        const buildProps = (folderStatistics: FolderStatistics) => buildNodePropertiesOverlayProps({
          detail,
          folderStatistics,
          node,
          pathDetails,
        });
        const session = openOverlaySession('node-properties', buildProps({ status: 'loading' }));
        void getNodeBucketUsage(Number(libraryId), nodeId).then(
          (buckets) => {
            void session.updateProps(buildProps({
              status: 'ready',
              buckets,
            })).catch((error) => {
              runtimeLogger.warn('文件夹属性统计结果未能更新到弹框:', error);
            });
          },
          (error) => {
            runtimeLogger.warn('文件夹属性统计暂不可用:', error);
            void session.updateProps(buildProps({ status: 'error' })).catch((updateError) => {
              runtimeLogger.warn('文件夹属性统计失败状态未能更新到弹框:', updateError);
            });
          },
        );
        await session.result;
        return;
      }

      const props = buildNodePropertiesOverlayProps({
        detail,
        node,
        pathDetails,
      });
      await openOverlay('node-properties', props);
    } catch (error: any) {
      runtimeLogger.error('加载节点属性失败:', error);
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, t('files.properties.loadFailed')));
    }
  }, [buildAncestorDetailPathByNodeId, buildNodePropertiesOverlayProps, libraryId]);

  return {
    showNodeProperties,
  };
}
