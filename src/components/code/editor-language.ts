import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { foldGutter } from '@codemirror/language';
import { getTranslator, type AppLocale, type MessageKey } from '@/shared/i18n';

const phraseKeys = {
  Find: 'viewer.editor.find',
  Replace: 'viewer.editor.replaceInput',
  next: 'viewer.editor.next',
  previous: 'viewer.editor.previous',
  all: 'viewer.editor.all',
  'match case': 'viewer.editor.caseSensitive',
  regexp: 'viewer.editor.regexp',
  'by word': 'viewer.editor.wholeWord',
  replace: 'viewer.editor.replace',
  'replace all': 'viewer.editor.replaceAll',
  close: 'viewer.editor.close',
  'Go to line': 'viewer.editor.goToLine',
  go: 'viewer.editor.go',
  'current match': 'viewer.editor.currentMatch',
  'on line': 'viewer.editor.onLine',
  'replaced match on line $': 'viewer.editor.replaceOnLine',
  'replaced $ matches': 'viewer.editor.replacedMatches',
  'Fold line': 'viewer.editor.foldLine',
  'Unfold line': 'viewer.editor.unfoldLine',
  'Folded lines': 'viewer.editor.foldedLines',
  'Unfolded lines': 'viewer.editor.unfoldedLines',
  to: 'viewer.editor.to',
  'folded code': 'viewer.editor.foldedCode',
  unfold: 'viewer.editor.unfoldLine',
  'Control character': 'viewer.editor.controlCharacter',
} satisfies Record<string, MessageKey>;

const languageCompartment = new Compartment();
const editorLanguages = new Map<AppLocale, Extension>();

function getEditorLanguage(locale: AppLocale): Extension {
  const cached = editorLanguages.get(locale);
  if (cached) return cached;
  const t = getTranslator(locale);
  const phrases = Object.fromEntries(Object.entries(phraseKeys).map(([phrase, key]) => [phrase, t(key)]));

  const extension = [
    EditorState.phrases.of(phrases),
    EditorView.contentAttributes.of({ 'aria-label': t('viewer.text.body') }),
    foldGutter({
    markerDOM(open) {
      const marker = document.createElement('span');
      marker.className = 'text-viewer-fold-marker';
      marker.dataset.open = String(open);
      marker.title = open ? t('viewer.editor.foldLine') : t('viewer.editor.unfoldLine');

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 10 10');
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', 'M3.4 1.6 6.6 5 3.4 8.4');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.25');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      marker.append(svg);
      return marker;
    },
  })];
  editorLanguages.set(locale, extension);
  return extension;
}

export function editorLanguageExtension(locale: AppLocale): Extension {
  return languageCompartment.of(getEditorLanguage(locale));
}

export function updateEditorLanguage(view: EditorView, locale: AppLocale) {
  const extension = getEditorLanguage(locale);
  if (languageCompartment.get(view.state) === extension) return;

  // The phrase facet redraws DOM panels. Retain the active search control and
  // uncommitted field text while CodeMirror retains the document and search state.
  const active = view.root.activeElement;
  const searchControl = active && view.dom.contains(active) && active.closest('.cm-search')
    ? active.getAttribute('name') : null;
  const searchInput = active?.tagName === 'INPUT' && (searchControl === 'search' || searchControl === 'replace')
    ? active as HTMLInputElement : null;
  const inputState = searchInput && {
    value: searchInput.value,
    start: searchInput.selectionStart,
    end: searchInput.selectionEnd,
    direction: searchInput.selectionDirection,
  };
  const scrollSnapshot = view.scrollSnapshot();
  view.dispatch({ effects: languageCompartment.reconfigure(extension) });
  view.dispatch({ effects: scrollSnapshot });

  if (!searchControl) return;
  const nextControl = [...view.dom.querySelectorAll<HTMLElement>('.cm-search [name]')]
    .find((control) => control.getAttribute('name') === searchControl);
  if (!nextControl) return;
  nextControl.focus({ preventScroll: true });
  if (inputState && nextControl.tagName === 'INPUT') {
    const field = nextControl as HTMLInputElement;
    field.value = inputState.value;
    field.setSelectionRange(inputState.start, inputState.end, inputState.direction ?? undefined);
  }
}
