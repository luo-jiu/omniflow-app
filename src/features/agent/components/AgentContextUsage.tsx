import styled from 'styled-components';
import type { AgentRunSnapshot } from '@/shared/agent/agent.types';
import { normalizeAgentContextUsage } from '@/shared/agent/agent-context-usage';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

const sources = { provider: 'agent.context.provider', 'provider-plus-estimate': 'agent.context.providerEstimate', estimate: 'agent.context.estimate' } as const;
const windows = { provider: 'agent.context.providerWindow', catalog: 'agent.context.catalogWindow', fallback: 'agent.context.fallbackWindow', internal: 'agent.context.internalWindow' } as const;

const Indicator = styled.span`
  height: 30px;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex: none;
  padding: 0 2px;
  border-radius: 4px;
  color: var(--app-text-muted);
  font-size: 12px;
  line-height: 20px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: default;
  svg { display: block; width: 16px; height: 16px; flex: none; }
  &:focus-visible { outline: 2px solid var(--semi-color-primary-light-active); outline-offset: 2px; }
`;

export default function AgentContextUsage({ run, busy }: { run?: AgentRunSnapshot; busy: boolean }) {
  const { locale, t } = useI18n();
  const normalized = normalizeAgentContextUsage(run?.contextUsage);
  const usage = normalized && normalized.windowTokens > 0 ? normalized : undefined;
  const percent = usage ? usage.estimatedInputTokens / usage.windowTokens * 100 : undefined;
  const formatPercent = (value: number) => getNumberFormatter(locale, { style: 'percent' }).format(value / 100);
  const percentage = percent === undefined ? '—' : percent > 100 ? `>${formatPercent(100)}` : percent > 0 && percent < 1 ? `<${formatPercent(1)}` : formatPercent(Math.floor(percent));
  const label = percent === undefined ? t('agent.context.unknown') : t('agent.context.used', { percent: percentage });
  const title = usage ? [
    t('agent.context.summary', { label, input: usage.estimatedInputTokens, window: usage.windowTokens }),
    busy ? t('agent.context.currentSnapshot') : t('agent.context.previousSnapshot'),
    t('agent.context.source', { source: t(sources[usage.source]), window: t(windows[usage.windowSource]) }),
    t('agent.context.reserve', { remaining: usage.remainingTokens, answer: usage.outputReserveTokens, tools: usage.toolReserveTokens }),
    t('agent.context.help'),
  ].join('\n') : busy ? t('agent.context.waiting', { label }) : t('agent.context.noSnapshot', { label });
  return <Indicator className="agent-context-usage" title={title} aria-label={title} tabIndex={0}>
    <svg viewBox="0 0 20 20" aria-hidden="true" fill="none">
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="2.5" opacity="0.25"
        strokeDasharray={usage ? undefined : '2 3'} />
      {percent !== undefined && <circle cx="10" cy="10" r="7" pathLength="100" stroke="currentColor"
        strokeWidth="2.5" strokeLinecap="butt" strokeDasharray={`${Math.min(100, percent)} 100`}
        transform="rotate(-90 10 10)" />}
    </svg>
    <span aria-hidden="true">{percentage}</span>
  </Indicator>;
}
