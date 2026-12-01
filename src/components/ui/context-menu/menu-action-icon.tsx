import { DIRECTORY_MENU_ICON_SIZE } from '@/shared/directory-menu';
import {
  DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH,
  DIRECTORY_MENU_ACTION_ICON_VIEW_BOX,
  DIRECTORY_MENU_ACTION_PAINT,
  DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '@/shared/directory-menu-action-icons';

export default function MenuActionIcon({ name, stroke }: { name: DirectoryMenuActionIcon; stroke?: string }) {
  const paint = DIRECTORY_MENU_ACTION_PAINT[name];
  return (
    <svg
      className="directory-menu-action-icon"
      width={DIRECTORY_MENU_ICON_SIZE}
      height={DIRECTORY_MENU_ICON_SIZE}
      viewBox={DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}
      fill={paint?.fill ?? 'none'}
      stroke={stroke ?? paint?.stroke ?? 'currentColor'}
      strokeWidth={DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {DIRECTORY_MENU_ACTION_PATHS[name].map(path => <path key={path} d={path} />)}
    </svg>
  );
}
