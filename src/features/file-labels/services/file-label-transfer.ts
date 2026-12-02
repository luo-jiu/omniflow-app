import type { FileLabelResult } from './file-label-results.api';
import type { FileLabelOrderKey } from './file-label-quick-actions';

export interface BrowseLocation {
  folder: FileLabelResult | null;
  labelEntryId?: number;
  filter: string;
  selected?: string;
  selectedKeys?: string[];
  expanded: ReadonlySet<string>;
  scroll: number;
}

type SavedLocation = Omit<BrowseLocation, 'expanded'> & { expanded: string[] };
export interface FileLabelTransferState {
  locations: SavedLocation[];
  index: number;
  pageLengths: [string, number][];
}

export class FileLabelTransferSessions {
  constructor(readonly scope: string) {}

  private readonly mounted = new Map<FileLabelOrderKey, () => FileLabelTransferState>();
  private readonly pending = new Map<FileLabelOrderKey, FileLabelTransferState>();
  register(key: FileLabelOrderKey, capture: () => FileLabelTransferState) {
    this.mounted.set(key, capture);
    this.pending.delete(key);
    return () => { if (this.mounted.get(key) === capture) this.mounted.delete(key); };
  }
  capture(key: FileLabelOrderKey) { return this.mounted.get(key)?.() ?? this.pending.get(key) ?? null; }
  prepare(key: FileLabelOrderKey, state: FileLabelTransferState) { this.pending.set(key, state); }
  initial(key: FileLabelOrderKey) { return this.pending.get(key); }
  discard(key: FileLabelOrderKey) { this.pending.delete(key); }
}

const rowPath = /^(?:\/[1-9]\d*)+$/;
export function validLabelTransferState(state: FileLabelTransferState | undefined, libraryId: number): boolean {
  return !!state && Array.isArray(state.locations) && state.locations.length > 0
    && Number.isSafeInteger(state.index) && state.index >= 0 && state.index < state.locations.length
    && Array.isArray(state.pageLengths) && state.pageLengths.every(entry => Array.isArray(entry)
      && typeof entry[0] === 'string' && Number.isSafeInteger(entry[1]) && entry[1] >= 0)
    && state.locations.every((location, i) => location
      && (i === 0 ? location.folder === null : location.folder?.type === 'dir'
        && location.folder.libraryId === libraryId && Number.isSafeInteger(location.folder.id) && location.folder.id > 0
        && typeof location.folder.name === 'string' && Number.isSafeInteger(location.folder.parentId))
      && (location.labelEntryId === undefined || Number.isSafeInteger(location.labelEntryId) && location.labelEntryId > 0)
      && typeof location.filter === 'string' && Number.isFinite(location.scroll)
      && (location.selected === undefined || typeof location.selected === 'string' && rowPath.test(location.selected))
      && (location.selectedKeys === undefined || Array.isArray(location.selectedKeys)
        && location.selectedKeys.every(key => typeof key === 'string' && rowPath.test(key)))
      && Array.isArray(location.expanded) && location.expanded.every(path => typeof path === 'string' && rowPath.test(path)));
}
