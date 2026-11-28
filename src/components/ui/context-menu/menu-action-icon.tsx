import { DIRECTORY_MENU_ICON_SIZE } from '@/shared/directory-menu';
import {
  DIRECTORY_MENU_ACTION_ICON_STROKE_WIDTH,
  DIRECTORY_MENU_ACTION_ICON_VIEW_BOX,
  DIRECTORY_MENU_ACTION_PATHS,
  type DirectoryMenuActionIcon,
} from '@/shared/directory-menu-action-icons';

export default function MenuActionIcon({ name }: { name: DirectoryMenuActionIcon }) {
  return (
    <svg
      className="directory-menu-action-icon"
      width={DIRECTORY_MENU_ICON_SIZE}
      height={DIRECTORY_MENU_ICON_SIZE}
      viewBox={DIRECTORY_MENU_ACTION_ICON_VIEW_BOX}
      fill="none"
      stroke="currentColor"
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
