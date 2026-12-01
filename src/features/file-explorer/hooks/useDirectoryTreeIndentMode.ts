import { createLocalChoicePreference } from '@/hooks/createLocalChoicePreference';

export type DirectoryTreeIndentMode = 'fixed-shallow' | 'uniform';

export const { useValue: useDirectoryTreeIndentMode, setValue: setDirectoryTreeIndentMode } =
  createLocalChoicePreference<DirectoryTreeIndentMode>(
    'app-directory-tree-indent-mode', 'fixed-shallow', ['fixed-shallow', 'uniform'],
  );
