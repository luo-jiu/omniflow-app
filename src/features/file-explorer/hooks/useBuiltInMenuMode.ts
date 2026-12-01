import { createLocalChoicePreference } from '@/hooks/createLocalChoicePreference';

export type BuiltInMenuMode = 'submenu' | 'inline';

export const { useValue: useBuiltInMenuMode, setValue: setBuiltInMenuMode } =
  createLocalChoicePreference<BuiltInMenuMode>('app-built-in-menu-mode', 'submenu', ['submenu', 'inline']);
