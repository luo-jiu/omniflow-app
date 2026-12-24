import { useI18n } from '@/shared/i18n/react';
import { useState } from 'react';
import styled from 'styled-components';
import OutlineIcon from '@/components/ui/outline-icon';
import { selectableItemStyles } from '@/components/ui/theme-foundation-styles';

export const DIRECTORY_SECTION_FONT_SIZE = '13px';

const HEADING_MOTION = '180ms ease-in-out';

const Heading = styled.h2`
  margin: 0;
  padding-inline: var(--tree-section-inset, 4px);
  width: 100%;
  box-sizing: border-box;
  color: var(--app-text-secondary);
  font-size: ${DIRECTORY_SECTION_FONT_SIZE};
  font-weight: 600;
  line-height: 18px;
`;

const Title = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Suffix = styled.span`
  flex: none;
  color: var(--app-text-muted);
  font-weight: 400;
`;

const Chevron = styled.span`
  margin-inline-start: auto;
  flex: none;
  display: inline-flex;
  color: var(--app-text-muted);
  opacity: 0;
  transition: rotate ${HEADING_MOTION};

  @media (hover: none) { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { transition: none; }
`;

const SectionAction = styled.button`
  ${selectableItemStyles}
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-height: 24px;
  padding-block: 2px;
  padding-inline: var(--tree-heading-padding, 6px);
  border: 0;
  border-radius: var(--app-radius-small);
  color: inherit;
  font: inherit;
  cursor: pointer;

  &[aria-expanded='true'] ${Chevron} { rotate: 90deg; }
  &:hover ${Chevron}, &:focus-visible ${Chevron} { opacity: 1; }
`;

export function DirectorySectionAction({ title, active, onOpen }: {
  title: string;
  active: boolean;
  onOpen: () => void;
}) {
  const [selected, setSelected] = useState(false);
  return <Heading data-directory-tree-section>
    <SectionAction type="button" aria-current={active ? 'page' : undefined} data-selected={active && selected}
      onClick={() => { setSelected(true); onOpen(); }} onBlur={() => setSelected(false)}>
      <Title>{title}</Title>
    </SectionAction>
  </Heading>;
}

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

export function DirectorySectionHeading({ title, suffix, expanded, controls, onToggle, className }: {
  title: string;
  suffix?: string;
  expanded: boolean;
  controls: string;
  onToggle: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <Heading className={className} aria-label={suffix ? title + suffix : title} data-directory-tree-section>
      <SectionAction type="button" aria-label={t(expanded ? 'files.tree.collapseSection' : 'files.tree.expandSection', { title })} aria-expanded={expanded}
        aria-controls={controls} onClick={onToggle}>
        <Title>{title}</Title>
        {suffix && <Suffix>{suffix}</Suffix>}
        <Chevron aria-hidden="true"><OutlineIcon name="chevron-right" inheritColor /></Chevron>
      </SectionAction>
    </Heading>
  );
}
