import type { WindowIpcBindings } from './workspaceWindowServices';
import { ipcMain } from 'electron';
import type { SystemVideoWindowController } from './systemVideoWindowController';
import type {
  SystemVideoWindowCommandPayload,
  SystemVideoWindowOpenPayload,
  SystemVideoWindowStatePayload,
} from './systemVideoWindowTypes';

export function registerSystemVideoWindowIpcHandlers(controller: SystemVideoWindowController, ipc: WindowIpcBindings = ipcMain) {
  ipc.handle('system-video-window:open', (_event, payload: SystemVideoWindowOpenPayload) => (
    controller.open(payload)
  ));

  ipc.handle('system-video-window:close', () => controller.close());

  ipc.handle('system-video-window:command', (_event, payload: SystemVideoWindowCommandPayload) => (
    controller.sendCommand(payload)
  ));

  ipc.on('system-video-window:host:track', (event, direction: 'previous' | 'next') => {
    controller.changeTrack(event.sender, direction);
  });

  ipc.on('system-video-window:host:ready', (event) => {
    controller.markReady(event.sender);
  });

  ipc.on('system-video-window:host:state', (_event, payload: SystemVideoWindowStatePayload) => {
    controller.updateState(payload);
  });

  ipc.on('system-video-window:host:close', () => {
    controller.close();
  });
}
