import { createLocalChoicePreference } from '@/hooks/createLocalChoicePreference';

export const audioPlayerThemes = ['cover', 'vinyl', 'lyrics'] as const;
export type AudioPlayerTheme = typeof audioPlayerThemes[number];

const theme = createLocalChoicePreference('app-audio-player-theme', 'cover', audioPlayerThemes);
const motion = createLocalChoicePreference('app-audio-theme-motion', 'on', ['on', 'off']);

export function useAudioPlayerTheme() {
  return [theme.useValue(), theme.setValue] as const;
}

function setMotion(enabled: boolean) {
  motion.setValue(enabled ? 'on' : 'off');
}

export function useAudioThemeMotion() {
  return [motion.useValue() === 'on', setMotion] as const;
}
