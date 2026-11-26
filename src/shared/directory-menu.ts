export const DIRECTORY_MENU_OPEN_CHANNEL = 'directory-menu:open';
export const DIRECTORY_MENU_CANCEL_CHANNEL = 'directory-menu:cancel';

export type DirectoryMenuIcon = 'DEF' | 'COMIC' | 'ASMR' | 'VIDEO' | 'AUDIO' | 'GALLERY';
export type DirectoryMenuIconTheme = 'material' | 'outline';

export type NativeDirectoryMenuItem =
  | { key: string; type: 'divider' }
  | { key: string; label: string; children: NativeDirectoryMenuItem[] }
  | { key: string; label: string; checked?: boolean; disabled?: boolean; icon?: DirectoryMenuIcon };

export interface NativeDirectoryMenuRequest {
  requestId: string;
  x: number;
  y: number;
  iconTheme: DirectoryMenuIconTheme;
  items: NativeDirectoryMenuItem[];
}

export type NativeDirectoryMenuResult = { type: 'action'; key: string } | { type: 'cancel' };

export interface NativeDirectoryMenuBridge {
  open(request: NativeDirectoryMenuRequest): Promise<NativeDirectoryMenuResult>;
  cancel(requestId: string): Promise<boolean>;
}
