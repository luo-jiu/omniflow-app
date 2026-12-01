const { contextBridge, ipcRenderer } = require('electron');

function subscribe(channel, callback) {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('workspaceTabs', {
  platform: process.platform,
  ready: () => ipcRenderer.send('tabs:ready'),
  refresh: () => ipcRenderer.send('tabs:refresh'),
  act: (action) => ipcRenderer.send('tabs:act', action),
  geometry: (geometry) => ipcRenderer.send('tabs:geometry', geometry),
  startDrag: (data) => ipcRenderer.send('tabs:drag-start', data),
  moveDrag: (point) => ipcRenderer.send('tabs:drag-move', point),
  endDrag: (point) => ipcRenderer.send('tabs:drag-end', point),
  cancelDrag: reason => ipcRenderer.send('tabs:drag-cancel', reason),
  onState: (callback) => subscribe('tabs:state', callback),
  onFullscreen: (callback) => subscribe('tabs:fullscreen', callback),
  onHint: (callback) => subscribe('tabs:hint', callback),
});
