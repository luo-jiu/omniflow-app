import type { AIServiceReasoningEffort } from '../ai-service.types';

import type { MessageKey } from '@/shared/i18n';

export const REASONING_EFFORT_KEYS = {
  auto: 'agent.model.level.auto',
  low: 'agent.model.level.low',
  medium: 'agent.model.level.medium',
  high: 'agent.model.level.high',
  xhigh: 'agent.model.level.xhigh',
  max: 'agent.model.level.max',
} as const satisfies Readonly<Record<AIServiceReasoningEffort, MessageKey>>;
