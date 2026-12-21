import { trackWindowEditor } from './window-editors';

export type LocalEditDecision = 'save' | 'discard' | 'cancel';

interface PendingEditor {
  revision(): number;
  pending(): boolean;
  decide(): Promise<LocalEditDecision>;
  save(): Promise<boolean>;
  discard(): void;
}

// The editor owns its buffer. Keep only callbacks while an edit or write is pending.
const editors = new Map<string, PendingEditor>();
const listeners = new Set<() => void>();

export function subscribeLocalEdits(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function localEditPending(id: string) {
  return editors.has(id);
}

export function trackLocalEdit(tabId: string, editor: PendingEditor) {
  editors.set(tabId, editor);
  const stop = trackWindowEditor('local');
  listeners.forEach(listener => listener());
  return () => {
    stop();
    if (editors.get(tabId) !== editor) return;
    editors.delete(tabId);
    listeners.forEach(listener => listener());
  };
}

function selected(ids?: readonly string[]) {
  return (ids ? [...new Set(ids)].map(id => editors.get(id)) : Array.from(editors.values()))
    .filter((editor): editor is PendingEditor => !!editor?.pending());
}

let deciding = false;

export async function confirmLocalEdits(ids?: readonly string[]) {
  const pending = selected(ids);
  if (!pending.length) return true;
  if (deciding) return false;
  deciding = true;
  try {
    // Don't discard an earlier tab if another tab cancels the same close operation.
    const discarded = new Map<PendingEditor, number>();
    for (const editor of pending) {
      if (!editor.pending()) continue;
      const revision = editor.revision();
      const choice = await editor.decide();
      if (choice === 'cancel' || revision !== editor.revision()) return false;
      if (choice === 'save') {
        if (!await editor.save()) return false;
      } else {
        discarded.set(editor, revision);
      }
    }
    // Other panes can still receive input while a prompt is open.
    if (selected(ids).some(editor => discarded.get(editor) !== editor.revision())) return false;
    for (const editor of discarded.keys()) editor.discard();
    return true;
  } finally {
    deciding = false;
  }
}

export function afterLocalEdits(ids: readonly string[] | undefined, proceed: () => void) {
  if (!selected(ids).length) return proceed();
  void confirmLocalEdits(ids).then(approved => { if (approved) proceed(); });
}
