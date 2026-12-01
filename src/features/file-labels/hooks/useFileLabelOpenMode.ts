import { createLocalChoicePreference } from '@/hooks/createLocalChoicePreference';

export type FileLabelOpenMode = 'view-default' | 'built-in' | 'folder';

export const { useValue: useFileLabelOpenMode, setValue: setFileLabelOpenMode } =
  createLocalChoicePreference<FileLabelOpenMode>(
    'app-file-label-open-mode', 'view-default', ['view-default', 'built-in', 'folder'],
  );
