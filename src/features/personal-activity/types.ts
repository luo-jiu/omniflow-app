export type ActivityKind = 'audio' | 'video' | 'comic' | 'image' | 'pdf' | 'text' | 'sheet';

export interface ActivityAnchor {
  kind: ActivityKind;
  seconds?: number;
  endSeconds?: number;
  /** One-based ordinal for display only. */
  index?: number;
  page?: number;
  totalPages?: number;
  /** Automatic comic progress only, as a fraction of the displayed image height. */
  offsetRatio?: number;
  line?: number;
  label?: string;
  cell?: string;
  excerpt?: string;
}

export interface ActivityTarget {
  libraryId: number;
  workId: number;
  itemId: number;
}

export interface ActivitySummary {
  workId: number;
  version: string;
  clearVersion: number;
  generation?: number;
  enabled?: boolean;
  anchor?: ActivityAnchor;
  itemId?: number;
  chapterId?: number;
  /** Actual work behind a nested archive position, with a display-only relative path. */
  sourceWorkId?: number;
  sourceWorkName?: string;
  lastUsedAt?: string;
  trialSeconds?: number;
  touched?: number;
  /** Distinct naturally completed tracks or episodes in a verified queue. */
  completedItems?: number;
  totalItems?: number;
  plays?: number;
  completed?: boolean;
  completionSource?: string;
}

export interface ActivityMark {
  id: number;
  workId: number;
  itemId: number;
  version: string;
  anchor: ActivityAnchor;
  note?: string;
  revision: number;
  invalid?: boolean;
  itemName?: string;
}

export interface ActivityMarkGroup {
  workId: number;
  name: string;
  type: 'file' | 'dir';
  path?: string;
  builtInType?: string;
  ext?: string;
  coverNodeId?: number;
  coverUpdatedAt?: string;
  marks: ActivityMark[];
}

export interface ActivityProgress extends ActivityTarget {
  anchor: ActivityAnchor;
  sessionId: string;
  coverage?: [number, number][];
  duration?: number;
  ended?: boolean;
  dwellMs?: number;
  navigated?: boolean;
  totalItems?: number;
}
