import styled from 'styled-components';
import { useI18n } from '@/shared/i18n/react';
import { FloatingViewerDockButton } from './floating-viewer-dock';
import { floatingViewerDockSurfaceStyles } from './floating-viewer-dock-styles';
import OutlineIcon from './outline-icon';

const Button = styled(FloatingViewerDockButton)`
  ${floatingViewerDockSurfaceStyles}
  position: absolute;
  bottom: 16px;
  right: 16px;
  z-index: 12;
  &:hover:not(:disabled) { background: var(--app-bg-popover); }
`;

export default function ViewerResetButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  const label = t('viewer.image.reset');
  return <Button title={label} aria-label={label} onClick={onClick}>
    <OutlineIcon name="reset-view" variant="rounded" inheritColor />
  </Button>;
}
