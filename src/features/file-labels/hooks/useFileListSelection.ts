import { useCallback, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { useGridMarquee } from '@/components/ui/use-grid-marquee';
import { useFileListBlur } from './useFileListBlur';
import type { FileResultRow } from './useFileResultMenu';

interface FileListSelectionOptions {
  viewport: RefObject<HTMLElement>;
  active: boolean;
  current?: boolean;
  marqueeScope: string | null;
  rows: readonly FileResultRow[];
  initialFocus?: string;
  initialSelection?: string[];
}

export function useFileListSelection({
  viewport, active, current = true, marqueeScope, rows, initialFocus, initialSelection,
}: FileListSelectionOptions) {
  const [focusKey, setFocusKey] = useState(initialFocus);
  const [selectedKeys, setSelectedKeys] = useState(() => initialSelection ?? (initialFocus ? [initialFocus] : []));
  const rangeAnchor = useRef(initialFocus);
  const clearSelection = useCallback(() => {
    setSelectedKeys([]);
    rangeAnchor.current = undefined;
  }, []);
  useFileListBlur(viewport, { active, enabled: current && selectedKeys.length > 0, onBlur: clearSelection });

  function selectOne(key: string) {
    setFocusKey(key);
    setSelectedKeys([key]);
    rangeAnchor.current = key;
  }

  function select(key: string, event: MouseEvent<HTMLElement>) {
    if (event.shiftKey) {
      const from = rows.findIndex(row => row.key === rangeAnchor.current);
      const to = rows.findIndex(row => row.key === key);
      const range = from < 0 ? [key] : rows.slice(Math.min(from, to), Math.max(from, to) + 1).map(row => row.key);
      setSelectedKeys(event.metaKey || event.ctrlKey ? [...new Set([...selectedKeys, ...range])] : range);
      if (from < 0) rangeAnchor.current = key;
    } else if (event.metaKey || event.ctrlKey) {
      setSelectedKeys(keys => keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key]);
      rangeAnchor.current = key;
    } else {
      return selectOne(key);
    }
    setFocusKey(key);
  }

  function handleSelectionKey(event: KeyboardEvent<HTMLElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a') {
      setSelectedKeys(rows.map(row => row.key));
    } else if (event.key === 'Escape' && selectedKeys.length) {
      clearSelection();
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  function focus(key?: string, preventScroll = false) {
    if (key) viewport.current?.querySelector<HTMLElement>(`[data-grid-select-key="${key}"]`)?.focus({ preventScroll });
  }

  function moveFocus(key?: string) {
    if (!key) return;
    selectOne(key);
    focus(key);
  }

  const marquee = useGridMarquee(active ? marqueeScope : null, selectedKeys, keys => {
    const last = keys.at(-1);
    setSelectedKeys(keys);
    setFocusKey(last);
    rangeAnchor.current = keys[0];
    focus(last, true);
  });

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    // The fallback menu is a React child rendered outside the scroll viewport.
    if (!event.currentTarget.contains(event.target as Node)) return;
    if (marqueeScope !== null) marquee.onPointerDown(event);
    else if (selectedKeys.length && !(event.target as Element).closest('[data-file-label-node-id], button')) clearSelection();
  }

  function onRemoved(ids: readonly number[]) {
    if (!ids.length) return;
    const removed = new Set(ids);
    const keys = new Set(rows.filter(row => removed.has(row.node.id)).map(row => row.key));
    setSelectedKeys(previous => previous.filter(key => !keys.has(key)));
    if (rangeAnchor.current && keys.has(rangeAnchor.current)) rangeAnchor.current = undefined;
  }

  return {
    focusKey, setFocusKey, selectedKeys, highlighted: new Set(marquee.visibleKeys), box: marquee.box,
    focused: rows.some(row => row.key === focusKey) ? focusKey : rows[0]?.key,
    selectOne, select, clearSelection, handleSelectionKey, moveFocus, onRemoved, onPointerDown,
  };
}
