import React from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { fetchActiveAIServiceModels, fetchAIServiceProfiles } from '@/features/ai-services/ai-service.api';
import type { AIServiceProfile } from '@/features/ai-services/ai-service.types';
import {
  EMPTY_AGENT_MODEL_PREFERENCES,
  loadAgentModelPreferences,
  saveAgentModelPreferences,
  type AgentModelPreferences,
} from '../agent-model-preferences';

function modelDiscoveryError(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  const authentication = /(?:^|Error: )((?:DeepSeek|OpenAI|Claude|Local) 鉴权失败（HTTP (?:401|403)），请在 AI 服务配置中更新有效的 API Key)$/u.exec(message);
  return authentication?.[1] || '读取模型失败。请刷新重试，或在 AI 服务配置中检查 Base URL 和 API Key。';
}

export function useAgentModelSelection(active: boolean) {
  const [activeProfile, setActiveProfile] = React.useState<AIServiceProfile | null>(null);
  const [models, setModels] = React.useState<string[]>([]);
  const [modelPreferences, setPreferences] = React.useState(EMPTY_AGENT_MODEL_PREFERENCES);
  const [loadingConfig, setLoadingConfig] = React.useState(true);
  const [loadingModels, setLoadingModels] = React.useState(false);
  const [configError, setConfigError] = React.useState<string | null>(null);
  const [modelLoadError, setModelLoadError] = React.useState<string | null>(null);
  const configRequestId = React.useRef(0);
  const modelRequestId = React.useRef(0);
  const currentPreferences = React.useRef(EMPTY_AGENT_MODEL_PREFERENCES);

  const setModelPreferences = React.useCallback((next: AgentModelPreferences) => {
    currentPreferences.current = next;
    setPreferences(next);
  }, []);

  const loadProfileModels = React.useCallback(async (
    profile: AIServiceProfile,
    options?: { forceRefresh?: boolean },
  ): Promise<boolean> => {
    const requestId = ++modelRequestId.current;
    setLoadingModels(true);
    setModelLoadError(null);
    try {
      const nextModels = options?.forceRefresh
        ? await fetchActiveAIServiceModels(options) : await fetchActiveAIServiceModels();
      if (requestId !== modelRequestId.current) return false;
      setModels(nextModels);
      const selected = currentPreferences.current;
      const preferred = selected.model ? selected : loadAgentModelPreferences(profile.id)?.preferences;
      const next = preferred && nextModels.includes(preferred.model)
        ? preferred : { ...EMPTY_AGENT_MODEL_PREFERENCES, model: nextModels[0] || '' };
      setModelPreferences(next);
      saveAgentModelPreferences(profile, next);
      return true;
    } catch (error) {
      if (requestId === modelRequestId.current) {
        setModelLoadError(modelDiscoveryError(error));
      }
      return false;
    } finally {
      if (requestId === modelRequestId.current) setLoadingModels(false);
    }
  }, [setModelPreferences]);

  React.useEffect(() => {
    if (!active) return;
    const requestId = ++configRequestId.current;
    setLoadingConfig(true);
    setLoadingModels(false);
    setConfigError(null);
    setModelLoadError(null);
    setModels([]);

    void (async () => {
      try {
        const snapshot = await fetchAIServiceProfiles();
        if (requestId !== configRequestId.current) return;
        const profile = snapshot.profiles.find(item => item.id === snapshot.activeProfileId) || null;
        const saved = profile ? loadAgentModelPreferences(profile.id) : null;
        // Legacy choices or choices behind an edited connection must be rediscovered first.
        const verified = saved && profile && saved.profileUpdatedAt === profile.updatedAt
          ? saved.preferences : EMPTY_AGENT_MODEL_PREFERENCES;
        setActiveProfile(profile);
        setModelPreferences(verified);
        if (profile && !verified.model) void loadProfileModels(profile);
      } catch (error) {
        if (requestId !== configRequestId.current) return;
        setActiveProfile(null);
        setModelPreferences(EMPTY_AGENT_MODEL_PREFERENCES);
        setConfigError(error instanceof Error ? error.message : '读取 AI 服务配置失败');
      } finally {
        if (requestId === configRequestId.current) setLoadingConfig(false);
      }
    })();
    return () => { configRequestId.current += 1; modelRequestId.current += 1; };
  }, [active, loadProfileModels, setModelPreferences]);

  const handleLoadModels = React.useCallback(async (options?: { forceRefresh?: boolean }) => {
    if (!activeProfile) {
      Toast.warning('请先在 AI 服务配置中启用一个服务');
      return false;
    }
    return loadProfileModels(activeProfile, options);
  }, [activeProfile, loadProfileModels]);

  const persistModelPreferences = React.useCallback((next: AgentModelPreferences) => {
    if (!activeProfile) return;
    setModelPreferences(next);
    saveAgentModelPreferences(activeProfile, next);
  }, [activeProfile, setModelPreferences]);

  return {
    activeProfile,
    configError,
    handleLoadModels,
    loadingConfig,
    loadingModels,
    modelLoadError,
    modelPreferences,
    models,
    persistModelPreferences,
  };
}
