import { useI18n } from '@/shared/i18n/react'
import { releaseAfterStagedUpload } from '../services/staged-upload-lifetime'
import { useBrowserWindowFeedback } from '@/features/embedded-browser/browser-window-feedback';
import React from 'react'

import { uploadManager } from '@/utils/uploadManager'
import {
  createUploadTaskInput,
  freezeUploadDeliveryTarget,
  resolveUploadBatchTerminal,
} from '@/modules/upload-center/services/upload-delivery-adapter'

import {
  cleanupTempImportPath,
  createTempImportDirectory,
  getTempImportFileInfo,
  revealStagedMediaOutput,
} from '../services/resource-import-file.api'

type FileWithPath = File & { path: string }

type UseResourceImportToLibraryInput = {
  libraryId: number
  onImportSuccess?: (payload: { parentId: number }) => Promise<void> | void
}

function toUploadFile(input: {
  name: string
  path: string
  size: number
}): FileWithPath {
  return {
    name: input.name,
    path: input.path,
    size: input.size,
    type: '',
  } as FileWithPath
}

export function useResourceImportToLibrary(input: UseResourceImportToLibraryInput) {
  const { t } = useI18n()
  const { toast: Toast } = useBrowserWindowFeedback();
  const { libraryId, onImportSuccess } = input
  const [importingOutputPath, setImportingOutputPath] = React.useState<string | null>(null)

  const createTaskTempImportDirectory = React.useCallback(async () => {
    return await createTempImportDirectory()
  }, [])

  const cleanupTaskTempImportDirectory = React.useCallback(async (directoryPath: string) => {
    const normalizedDirectoryPath = String(directoryPath || '').trim()
    if (!normalizedDirectoryPath) {
      return false
    }
    return await cleanupTempImportPath(normalizedDirectoryPath).catch(() => false)
  }, [])

  const importOutputToLibrary = React.useCallback(async (
    outputPath: string,
    targetFolder: { id: number; pathLabel: string; storageProvider?: string },
    stagingDirectory: string,
    delivery?: { isCurrent: () => boolean; onSettled: (imported: boolean) => void },
  ) => {
    const normalizedOutputPath = String(outputPath || '').trim()
    const release = (imported: boolean) => {
      delivery?.onSettled(imported)
      void cleanupTaskTempImportDirectory(stagingDirectory)
    }
    let queued = false
    setImportingOutputPath(normalizedOutputPath)
    try {
      if (!normalizedOutputPath) throw new Error(t('media.tool.outputMissing'))
      const fileInfo = await getTempImportFileInfo(normalizedOutputPath)
      const file = toUploadFile({
        name: fileInfo.name,
        path: fileInfo.filePath,
        size: fileInfo.size,
      })
      const target = freezeUploadDeliveryTarget({
        fileName: fileInfo.name,
        libraryId,
        parentId: targetFolder.id,
        relativePath: fileInfo.name,
      })
      if (delivery && !delivery.isCurrent()) throw new Error(t('media.tool.importCancelled'))
      const batch = uploadManager.createBatch([{
        ...createUploadTaskInput(file, target),
        ...(targetFolder.storageProvider && { storageProvider: targetFolder.storageProvider, conflictPolicy: 'auto_rename' }),
      }])
      queued = true
      releaseAfterStagedUpload(uploadManager, batch.taskIds[0], release)
      const terminal = await resolveUploadBatchTerminal(batch)
      if (terminal !== 'completed') {
        throw new Error(t(terminal === 'cancelled' ? 'media.tool.importCancelled' : 'media.tool.importRetry'))
      }

      try {
        await onImportSuccess?.({ parentId: targetFolder.id })
      } catch (error: any) {
        Toast.warning(error?.message || t('media.tool.refreshFailed'))
      }
      Toast.success(t('media.tool.imported'))
    } catch (error) {
      if (!queued && normalizedOutputPath) {
        if (delivery && !delivery.isCurrent()) {
          release(false)
          throw error
        }
        delivery?.onSettled(false)
        const revealed = await revealStagedMediaOutput(normalizedOutputPath).catch(() => false)
        if (revealed) throw new Error(t('media.tool.importRetained', { path: normalizedOutputPath }))
      }
      throw error
    } finally {
      if (!normalizedOutputPath) release(false)
      setImportingOutputPath((current) => (
        current === normalizedOutputPath ? null : current
      ))
    }
  }, [Toast, cleanupTaskTempImportDirectory, libraryId, onImportSuccess, t])

  return {
    cleanupTaskTempImportDirectory,
    createTaskTempImportDirectory,
    importingOutputPath,
    importOutputToLibrary,
  }
}
