interface HistoryShortcutModifiers {
  meta?: boolean;
  control?: boolean;
  shift?: boolean;
  alt?: boolean;
  isComposing?: boolean;
  isAutoRepeat?: boolean;
}

export function matchesBrowserHistoryShortcut(mac: boolean, key: string, input: HistoryShortcutModifiers) {
  if (input.shift || input.alt || input.isComposing || input.isAutoRepeat) return false;
  return mac
    ? !!input.meta && !input.control && key.toLowerCase() === 'y'
    : !!input.control && !input.meta && key.toLowerCase() === 'h';
}
