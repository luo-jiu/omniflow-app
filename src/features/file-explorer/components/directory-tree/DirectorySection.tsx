import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';

export const DIRECTORY_SECTION_FONT_SIZE = '13px';

const HEADING_MOTION = '180ms ease-in-out';

const Heading = styled.h2`
  margin: 0;
  display: flex;
  align-items: center;
  gap: 4px;
  width: fit-content;
  max-width: 100%;
  box-sizing: border-box;
  color: var(--app-text-secondary);
  font-size: ${DIRECTORY_SECTION_FONT_SIZE};
  font-weight: 600;
  line-height: 18px;

  > span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &:hover > button, > button:focus-visible {
    opacity: 1;
    pointer-events: auto;
  }
`;

const Toggle = styled.button`
  ${focusVisibleStyles}
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-small);
  background: transparent;
  color: var(--app-text-muted);
  cursor: pointer;
  opacity: 0;
  pointer-events: none;

  &:hover, &:active { color: var(--app-text); }

  > span { rotate: 0deg; transition: rotate ${HEADING_MOTION}; }
  &[aria-expanded='true'] > span { rotate: 90deg; }

  @media (hover: none) {
    opacity: 1;
    pointer-events: auto;
  }

  @media (prefers-reduced-motion: reduce) {
    > span { transition: none; }
  }
`;

export const DirectorySectionBody = styled.div`
  interpolate-size: allow-keywords;
  height: auto;
  overflow-y: clip;
  transition: height ${HEADING_MOTION}, visibility 0s, min-width 0s, overflow-x 0s allow-discrete;

  > * { interpolate-size: numeric-only; }

  &[data-expanded='false'] {
    height: 0;
    visibility: hidden;
    overflow-x: clip;
    transition-delay: 0s, 180ms, 180ms, 180ms;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`;

export function DirectorySectionHeading({ title, expanded, controls, onToggle, className }: {
  title: string;
  expanded: boolean;
  controls: string;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <Heading className={className} aria-label={title} data-directory-tree-section>
      <span title={title}>{title}</span>
      <Toggle type="button" aria-label={`${expanded ? '折叠' : '展开'}${title}`} aria-expanded={expanded}
        aria-controls={controls} onClick={onToggle}>
        <OutlineIcon name="chevron-right" inheritColor />
      </Toggle>
    </Heading>
  );
}
