import {
  Activity, Archive, ArchiveRestore, ArrowLeft, ArrowRight, ArrowUpToLine, BookOpen, Bookmark,
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsLeftRight, ChevronsRightLeft, CircleAlert, CircleCheck, CircleHelp, CircleX,
  CloudUpload, Columns2, Cookie, Copy, Database, Download, FastForward, File, FileArchive, FileAudio, FileImage, FilePenLine, FileSpreadsheet, FileText, FileVideo,
  FolderClosed, FolderInput, FolderOpen,
  FolderPlus, GalleryVertical, Globe, HardDrive, Headphones, History, House, KeyRound, LayoutGrid, List, ListVideo, LoaderCircle, Maximize, Minimize, Minus,
  Music2, PanelRight, Pause, PictureInPicture2, Play, Plus, RectangleVertical, Repeat, Repeat1, Rewind,
  RotateCw, Search, Settings, Shuffle, SkipBack, SkipForward, SlidersHorizontal, Sparkles, SquareTerminal,
  Star, Tags, Trash2, Volume1, Volume2, VolumeX, Wrench,
} from 'lucide-react';
import styled from 'styled-components';
import {
  ROUNDED_OUTLINE_ICON_SIZE,
  ROUNDED_OUTLINE_ICON_STROKE_WIDTH,
  ROUNDED_OUTLINE_ICON_VIEW_BOX,
  ROUNDED_OUTLINE_PATHS,
} from '@/shared/rounded-outline-icons';

const icons = { bookmark: Bookmark, upload: CloudUpload, copy: Copy, history: History, home: House, plus: Plus, settings: Settings, trash: Trash2, star: Star, activity: Activity, wrench: Wrench, agent: Sparkles, folder: FolderClosed, tools: SlidersHorizontal, browser: Globe, refresh: RotateCw, back: ArrowLeft, forward: ArrowRight, loading: LoaderCircle,
  headphones: Headphones, archive: Archive, 'archive-restore': ArchiveRestore, play: Play, book: BookOpen, edit: FilePenLine, file: FileText, search: Search, terminal: SquareTerminal,
  'file-generic': File, 'file-image': FileImage, 'file-video': FileVideo, 'file-audio': FileAudio, 'file-archive': FileArchive, 'file-spreadsheet': FileSpreadsheet,
  move: FolderInput, 'folder-plus': FolderPlus, 'folder-open': FolderOpen, check: CircleCheck, 'circle-x': CircleX, alert: CircleAlert, help: CircleHelp, tags: Tags,
  'back-to-top': ArrowUpToLine, 'scroll-pages': GalleryVertical, 'single-page': RectangleVertical, 'double-page': Columns2,
  pause: Pause, 'skip-back': SkipBack, 'skip-forward': SkipForward, rewind: Rewind, 'fast-forward': FastForward,
  list: List, 'layout-grid': LayoutGrid, 'video-list': ListVideo, repeat: Repeat, 'repeat-one': Repeat1, shuffle: Shuffle,
  'volume-low': Volume1, 'volume-high': Volume2, muted: VolumeX, 'panel-right': PanelRight,
  'picture-in-picture': PictureInPicture2, 'wide-enter': ChevronsLeftRight, 'wide-exit': ChevronsRightLeft,
  maximize: Maximize, minimize: Minimize, minus: Minus, music: Music2, database: Database, 'hard-drive': HardDrive,
  download: Download, cookie: Cookie, key: KeyRound,
  'chevron-down': ChevronDown, 'chevron-left': ChevronLeft, 'chevron-right': ChevronRight, 'chevron-up': ChevronUp };

export type OutlineIconName = keyof typeof icons;

type OutlineIconProps = {
  selected?: boolean;
  inheritColor?: boolean;
} & (
  | { name: OutlineIconName; variant?: undefined }
  | { name: keyof typeof ROUNDED_OUTLINE_PATHS; variant: 'rounded' }
);

const Slot = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 16px;
  height: 16px;
  line-height: 0;
  color: var(--app-text-secondary);
  &, && svg, && svg * { transition: none; }
  button:has(&) { transition: none; }
  button:hover &, button:focus-visible & { color: var(--app-text); }
  button:disabled & { color: var(--app-text-muted); }
  &[data-selected='true'], button:hover &[data-selected='true'], button:focus-visible &[data-selected='true'] { color: var(--app-accent); }
  &[data-inherit-color], button:hover &[data-inherit-color], button:focus-visible &[data-inherit-color], button:disabled &[data-inherit-color] { color: inherit; }
  &&& svg { display: block; width: 16px; height: 16px; overflow: visible; }
  && svg, && svg * { color: inherit; fill: none; }
  && svg * { vector-effect: non-scaling-stroke; }
`;

export default function OutlineIcon({ name, variant, selected = false, inheritColor = false }: OutlineIconProps) {
  let glyph;
  if (variant === 'rounded') {
    glyph = (
      <svg
        width={ROUNDED_OUTLINE_ICON_SIZE}
        height={ROUNDED_OUTLINE_ICON_SIZE}
        viewBox={ROUNDED_OUTLINE_ICON_VIEW_BOX}
        fill="none"
        stroke="currentColor"
        strokeWidth={ROUNDED_OUTLINE_ICON_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
      >
        {ROUNDED_OUTLINE_PATHS[name].map(path => <path key={path} d={path} />)}
      </svg>
    );
  } else {
    const Icon = icons[name];
    glyph = <Icon size={16} strokeWidth={1.25} focusable="false" />;
  }

  return <Slot className="app-outline-icon" aria-hidden="true" data-selected={selected} data-inherit-color={inheritColor || undefined}>
    {glyph}
  </Slot>;
}
