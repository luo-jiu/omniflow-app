import type { ComponentProps } from 'react';
import styled from 'styled-components';
import { floatingViewerDockSurfaceStyles } from '@/components/ui/floating-viewer-dock-styles';
import { ActivityMarkButton } from '@/features/personal-activity';

const Dock = styled.div`
  ${floatingViewerDockSurfaceStyles}
  position: absolute;
  display: flex;
  bottom: 16px;
  left: 16px;
  z-index: 12;
  border-radius: var(--app-radius-medium);
`;

export function ImageMarkButton(props: ComponentProps<typeof ActivityMarkButton>) {
  return <Dock><ActivityMarkButton {...props} /></Dock>;
}
