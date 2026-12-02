import path from 'node:path';
import { dialog, type BrowserWindow, type IpcMain, type IpcMainInvokeEvent } from 'electron';

import type {
  QQMusicLyricsErrorPayload,
  QQMusicLyricsOperation,
  QQMusicLyricsSearchInput,
  QQMusicLyricsStatus,
} from '@/shared/qqmusic-lyrics/qqmusic-lyrics.types';
import {
  getQQMusicLyricsStatus,
  previewQQMusicLyrics,
  QQMUSIC_APPLICATION_SUPPORT,
  QQMusicLyricsServiceError,
  searchQQMusicLyrics,
} from '../service/qqMusicLyricsService';
import { assertMainWindowQQMusicLyricsSender } from './aiServiceAccess';

interface RegisterQQMusicLyricsIpcOptions {
  getMainWindow: (sender: Electron.WebContents) => BrowserWindow | null;
}

async function runOperation<T>(task: () => Promise<T>): Promise<QQMusicLyricsOperation<T>> {
  try {
    return { data: await task(), ok: true };
  } catch (error) {
    const payload: QQMusicLyricsErrorPayload = error instanceof QQMusicLyricsServiceError
      ? { code: error.code, message: error.message }
      : { code: 'DATABASE_READ_FAILED', message: 'QQ 音乐本地歌词操作失败' };
    return { error: payload, ok: false };
  }
}

export function registerQQMusicLyricsIpc(
  ipcMain: IpcMain,
  options: RegisterQQMusicLyricsIpcOptions,
) {
  let accessDialogOpen = false;

  function requireMainWindow(event: IpcMainInvokeEvent) {
    assertMainWindowQQMusicLyricsSender(event, options.getMainWindow);
  }

  ipcMain.handle('qqmusic-lyrics:status', (event) => {
    requireMainWindow(event);
    return getQQMusicLyricsStatus();
  });

  ipcMain.handle('qqmusic-lyrics:request-cache-access', (event) => {
    const owner = options.getMainWindow(event.sender);
    assertMainWindowQQMusicLyricsSender(event, () => owner);
    return runOperation<QQMusicLyricsStatus | null>(async () => {
      if (process.platform !== 'darwin' || !owner || accessDialogOpen) return null;
      accessDialogOpen = true;
      try {
        const { canceled, filePaths } = await dialog.showOpenDialog(owner, {
          buttonLabel: '允许读取',
          defaultPath: path.dirname(QQMUSIC_APPLICATION_SUPPORT),
          message: '请选择 QQMusicMac 文件夹，供 OmniFlow 只读访问本地曲库和歌词缓存。',
          properties: ['openDirectory'],
          title: '选择 QQ 音乐缓存目录',
        });
        if (canceled) return null;
        requireMainWindow(event);
        if (filePaths.length !== 1 || path.resolve(filePaths[0]) !== QQMUSIC_APPLICATION_SUPPORT) {
          throw new QQMusicLyricsServiceError('INVALID_REQUEST', '请选择 QQMusicMac 缓存目录');
        }
        return await getQQMusicLyricsStatus();
      } finally {
        accessDialogOpen = false;
      }
    });
  });
  ipcMain.handle('qqmusic-lyrics:search', (event, input: QQMusicLyricsSearchInput) => {
    requireMainWindow(event);
    return runOperation(() => searchQQMusicLyrics(input));
  });
  ipcMain.handle('qqmusic-lyrics:preview', (event, songId: number) => {
    requireMainWindow(event);
    return runOperation(() => previewQQMusicLyrics(songId));
  });
}
