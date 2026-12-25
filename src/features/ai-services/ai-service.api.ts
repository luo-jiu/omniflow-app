import type {
  AIServiceCompletionInput,
  AIServiceRunSessionHandle,
  AIServiceSaveInput,
  AIServiceSnapshot,
} from './ai-service.types';
import type { AIServiceModelCapabilities } from '@/shared/ai-fast-mode';
import { AI_SERVICE_STORE_UNAVAILABLE } from '@/shared/ai-service-errors';
import { getTranslator } from '@/shared/i18n';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';

function rethrowServiceError(error: unknown): never {
  // Electron may prefix the message with the channel and exception type.
  if (error instanceof Error && error.message.endsWith(AI_SERVICE_STORE_UNAVAILABLE)) {
    throw new Error(getTranslator(getCurrentAppLanguage())('ai-service.loadFailed'));
  }
  throw error;
}

function bridge() {
  if (!window.electronAIService) {
    throw new Error('当前环境不支持本地 AI 服务配置');
  }
  return window.electronAIService;
}

export function fetchAIServiceProfiles(): Promise<AIServiceSnapshot> {
  return bridge().list().catch(rethrowServiceError);
}

export function saveAIServiceProfile(input: AIServiceSaveInput): Promise<AIServiceSnapshot> {
  return bridge().save(input).catch(rethrowServiceError);
}

export function revealAIServiceProfileApiKey(id: string): Promise<string> {
  return bridge().revealApiKey(id).catch(rethrowServiceError);
}

export function activateAIServiceProfile(id: string): Promise<AIServiceSnapshot> {
  return bridge().setActive(id).catch(rethrowServiceError);
}

export function reorderAIServiceProfiles(orderedIds: string[]): Promise<AIServiceSnapshot> {
  return bridge().reorder(orderedIds).catch(rethrowServiceError);
}

export function duplicateAIServiceProfile(id: string): Promise<AIServiceSnapshot> {
  return bridge().duplicate(id).catch(rethrowServiceError);
}

export function deleteAIServiceProfile(id: string): Promise<AIServiceSnapshot> {
  return bridge().delete(id).catch(rethrowServiceError);
}

export function fetchActiveAIServiceModels(options?: { forceRefresh?: boolean }): Promise<string[]> {
  return bridge().listModels(options).catch(rethrowServiceError);
}

export function fetchAIServiceModelCapabilities(model: string): Promise<AIServiceModelCapabilities> {
  return bridge().getModelCapabilities(model).catch(rethrowServiceError);
}

export function beginAIServiceRun(profileId: string): Promise<AIServiceRunSessionHandle> {
  return bridge().beginRun(profileId).catch(rethrowServiceError);
}

export function endAIServiceRun(runSessionId: string): Promise<boolean> {
  return bridge().endRun(runSessionId);
}

export function completeWithAIService(input: AIServiceCompletionInput): Promise<string> {
  return bridge().complete(input).catch(rethrowServiceError);
}
