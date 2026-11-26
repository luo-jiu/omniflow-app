import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loadAgentModelPreferences,
  saveAgentModelPreferences,
} from './agent-model-preferences';

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    clear: () => values.clear(),
    getItem: (key: string) => values.get(key) ?? null,
    key: (index: number) => Array.from(values.keys())[index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key: string) => values.delete(key),
    setItem: (key: string, value: string) => values.set(key, String(value)),
  } as Storage;
}

describe('Agent model preferences', () => {
  const profile = { id: 'profile-a', updatedAt: 'revision-1' };
  const load = () => loadAgentModelPreferences(profile.id)?.preferences;
  const save = (preferences: Parameters<typeof saveAgentModelPreferences>[1]) => saveAgentModelPreferences(profile, preferences);

  it('retires legacy Composer budget overrides without clearing other preferences', () => {
    save({ model: 'gpt-5.4', reasoningEffort: 'high' });
    const keys = ['agent-model-budget:v1:["profile-a","model-a"]', 'agent-model-budget:v1:["profile-b","model-b"]'];
    keys.forEach(key => localStorage.setItem(key, '{"contextWindowTokens":4096}'));
    localStorage.setItem('other-setting', 'keep');
    expect(load()).toEqual({ model: 'gpt-5.4', reasoningEffort: 'high' });
    keys.forEach(key => expect(localStorage.getItem(key)).toBeNull());
    expect(localStorage.getItem('other-setting')).toBe('keep');
  });

  it('uses normal model preferences even if legacy cleanup is unavailable', () => {
    save({ model: 'gpt-5.4', reasoningEffort: 'high' });
    localStorage.setItem('agent-model-budget:v1:old', 'invalid');
    vi.spyOn(localStorage, 'removeItem').mockImplementation(() => { throw new Error('storage unavailable'); });
    expect(load()).toEqual({ model: 'gpt-5.4', reasoningEffort: 'high' });
  });
  beforeEach(() => {
    vi.stubGlobal('localStorage', createStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists the selected model and reasoning effort locally', () => {
    save({ model: 'gpt-5.2', reasoningEffort: 'high' });

    expect(load()).toEqual({
      model: 'gpt-5.2',
      reasoningEffort: 'high',
    });
  });

  it.each(['xhigh', 'max'] as const)('preserves the %s reasoning preference', (reasoningEffort) => {
    save({ model: 'gpt-6.1-sol', reasoningEffort });
    expect(load()).toEqual({ model: 'gpt-6.1-sol', reasoningEffort });
  });

  it('drops unsupported Ultra from stored preferences', () => {
    localStorage.setItem('agent-model-preferences:v1', JSON.stringify({ model: 'gpt-6.1-sol', reasoningEffort: 'ultra' }));
    expect(load()).toEqual({ model: 'gpt-6.1-sol', reasoningEffort: 'auto' });
  });

  it('persists Fast independently from reasoning and accepts only an explicit boolean', () => {
    save({ model: 'gpt-6.1-sol', reasoningEffort: 'low', fastMode: true });
    expect(load()).toEqual({ model: 'gpt-6.1-sol', reasoningEffort: 'low', fastMode: true });
    save({ model: 'gpt-6.1-sol', reasoningEffort: 'max', fastMode: false });
    expect(load()).toEqual({ model: 'gpt-6.1-sol', reasoningEffort: 'max', fastMode: false });
  });

  it('does not treat legacy choices as verified for any profile', () => {
    localStorage.setItem('agent-model-preferences:v1', JSON.stringify({ model: 'gpt-6.1-sol', fastMode: 'true' }));
    expect(loadAgentModelPreferences(profile.id)).toEqual({
      preferences: { model: 'gpt-6.1-sol', reasoningEffort: 'auto' },
    });
  });

  it('restores different choices for different profiles', () => {
    save({ model: 'gpt-6.1-sol', reasoningEffort: 'max', fastMode: true });
    saveAgentModelPreferences({ id: 'deepseek', updatedAt: 'revision-2' }, { model: 'deepseek-chat', reasoningEffort: 'auto' });
    expect(load()).toEqual({ model: 'gpt-6.1-sol', reasoningEffort: 'max', fastMode: true });
    expect(loadAgentModelPreferences('deepseek')).toEqual({
      profileUpdatedAt: 'revision-2',
      preferences: { model: 'deepseek-chat', reasoningEffort: 'auto' },
    });
  });

  it('falls back when stored preferences are invalid', () => {
    localStorage.setItem('agent-model-preferences:v1', '{');

    expect(load()).toBeUndefined();
    expect(localStorage.getItem('agent-model-preferences:v1')).toBeNull();
  });
});
