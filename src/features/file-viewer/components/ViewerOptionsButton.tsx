import { useI18n } from '@/shared/i18n/react';
import { useContext } from 'react';
import OutlineIcon from '@/components/ui/outline-icon';
import { FloatingViewerDockButton } from '@/components/ui/floating-viewer-dock';
import { ViewerOptionsContext } from './viewer-options.context';

export default function ViewerOptionsButton({ disabled }: { disabled?: boolean }) {
  const { t } = useI18n();
  const options = useContext(ViewerOptionsContext);
  if (!options) return null;
  const label = t(options.unavailable ? 'viewer.dispatcher.settingsFallback' : 'viewer.dispatcher.settings');
  return <FloatingViewerDockButton disabled={disabled} onClick={options.open} title={label} aria-label={label} aria-haspopup="dialog">
    <OutlineIcon name={options.unavailable ? 'alert' : 'settings'} />
  </FloatingViewerDockButton>;
}
