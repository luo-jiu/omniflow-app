import type { AIServiceProfile, AIServiceReasoningEffort } from '@/features/ai-services/ai-service.types';
import { normalizeAIServiceReasoningEffort } from '@/shared/ai-model-catalog';

const LEGACY_MODEL_PREFERENCES_KEY = 'agent-model-preferences:v1';
const AGENT_MODEL_PREFERENCES_PREFIX = 'agent-model-preferences:v2:';
const LEGACY_MODEL_BUDGET_PREFIX = 'agent-model-budget:v1:';

export interface AgentModelPreferences {
  model: string;
  reasoningEffort: AIServiceReasoningEffort;
  fastMode?: boolean;
}

export const EMPTY_AGENT_MODEL_PREFERENCES: AgentModelPreferences = { model: '', reasoningEffort: 'auto' };

interface SavedAgentModelPreferences {
  preferences: AgentModelPreferences;
  profileUpdatedAt?: string;
}

function readPreferences(key: string): SavedAgentModelPreferences | null {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AgentModelPreferences> & { profileUpdatedAt?: unknown };
    return {
      preferences: {
        model: typeof parsed.model === 'string' ? parsed.model : '',
        reasoningEffort: normalizeAIServiceReasoningEffort(parsed.reasoningEffort),
        ...(typeof parsed.fastMode === 'boolean' ? { fastMode: parsed.fastMode } : {}),
      },
      ...(typeof parsed.profileUpdatedAt === 'string' ? { profileUpdatedAt: parsed.profileUpdatedAt } : {}),
    };
  } catch {
    localStorage.removeItem(key);
    return null;
  }
}

export function loadAgentModelPreferences(profileId: string): SavedAgentModelPreferences | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    // Retire only the removed Composer preference, leaving other app data intact.
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(LEGACY_MODEL_BUDGET_PREFIX)) localStorage.removeItem(key);
    }
  } catch { /* Unavailable storage cannot re-enable client-side budget overrides. */ }
  const scoped = readPreferences(`${AGENT_MODEL_PREFERENCES_PREFIX}${profileId}`);
  if (scoped) return scoped;
  const legacy = readPreferences(LEGACY_MODEL_PREFERENCES_KEY);
  return legacy ? { preferences: legacy.preferences } : null;
}

export function saveAgentModelPreferences(
  profile: Pick<AIServiceProfile, 'id' | 'updatedAt'>,
  preferences: AgentModelPreferences,
): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(`${AGENT_MODEL_PREFERENCES_PREFIX}${profile.id}`, JSON.stringify({
    profileUpdatedAt: profile.updatedAt,
    model: String(preferences.model || ''),
    reasoningEffort: normalizeAIServiceReasoningEffort(preferences.reasoningEffort),
    ...(typeof preferences.fastMode === 'boolean' ? { fastMode: preferences.fastMode } : {}),
  }));
}
