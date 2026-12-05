import type { ReactNode } from 'react'
import { IconChevronRightStroked } from '@douyinfe/semi-icons'
import styled from 'styled-components'
import { focusVisibleStyles } from './theme-foundation-styles'

const Summary = styled.summary`
  ${focusVisibleStyles}
  display: flex;
  align-items: center;
  min-height: 22px;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
  &::marker { content: ''; }
  &::-webkit-details-marker { display: none; }

  .disclosure-glyph {
    flex: none;
    width: 10px;
    height: 10px;
    font-size: 10px;
    margin-inline: 6px;
    color: var(--app-text-muted);
    transition: transform 180ms ease;
  }
  details[open] > & > .disclosure-glyph { transform: rotate(90deg); }
  @media (prefers-reduced-motion: reduce) {
    .disclosure-glyph { transition: none; }
  }
`

export function DisclosureSummary({ children }: { children: ReactNode }) {
  return <Summary><IconChevronRightStroked className="disclosure-glyph" aria-hidden="true" />{children}</Summary>
}
