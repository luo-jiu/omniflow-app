export const reserveMediaStart = (intent: import('../../../../electron/service/embedded-browser/contracts/media-selection').WorkspaceMediaStart) =>
  window.electronAPI?.reserveMediaStart?.(intent);
export const releaseMediaStart = (id?: string) => id && window.electronAPI?.releaseMediaStart?.(id).catch(() => undefined);
