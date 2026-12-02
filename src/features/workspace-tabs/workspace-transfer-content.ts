import { useRef } from 'react';
import { flushSync } from 'react-dom';
import type { FileViewerContextType } from '@/contexts/file-viewer.context';
import { getFileLabelOrderKey, type FileLabelOrderKey } from '@/features/file-labels/services/file-label-quick-actions';
import { FileLabelTransferSessions, validLabelTransferState } from '@/features/file-labels/services/file-label-transfer';
import type { TagItem } from '@/features/tag-management/services/tag.api';
import { findFileLabelPreset } from '@/shared/file-label-presets';
import type { FileTransferPayload, TransferredContent } from '@/shared/workspace-file-transfer';
import { focusedContent, locateWorkspaceTab, type WorkspaceTabLayout, type WorkspaceTabGroup } from './layout';
import type { WorkspaceWindows } from './WorkspaceWindowView';
import { canReceiveTransferFile, describeTransferFile, receiveTransferFile } from './workspace-transfer-file';

type Options = {
  account: string | null; libraryId: number; files: FileViewerContextType; workspace: WorkspaceWindows;
  labels: ReadonlyMap<FileLabelOrderKey, TagItem>; labelSessions: FileLabelTransferSessions;
  addLabel(tag: TagItem): void;
  removeLabels(keys: FileLabelOrderKey[], closing: Set<string>): void;
  showMain(label: boolean): void;
};
const members = (group: WorkspaceTabGroup) => group.right ? [group.left, group.right] : [group.left];
const labelId = (tag: TagItem) => 'file-label:' + getFileLabelOrderKey(tag);
const contentId = (entry: TransferredContent) => entry.kind === 'file' ? entry.file.tab.id : labelId(entry.tag);

export function insertTransferredGroup(layout: WorkspaceTabLayout, group: WorkspaceTabGroup, windowId: string, before: string | null) {
  const target = layout.windows[windowId];
  if (!target || members(group).some(id => locateWorkspaceTab(layout, id))) return layout;
  const tabs = target.tabs.slice();
  const index = tabs.findIndex(tab => tab.id === before);
  tabs.splice(index < 0 ? tabs.length : index, 0, group);
  return { ...layout, windows: { ...layout.windows, [windowId]: { tabs, activeId: group.id } } };
}

/** Validate all members before hydrating either side of a pair. */
export function validTransferGroup(payload: FileTransferPayload, options: Pick<Options, 'account' | 'libraryId' | 'files'>) {
  if (!options.account || payload?.libraryId !== options.libraryId || !payload.group || !Array.isArray(payload.contents)) return false;
  const { group, contents } = payload;
  if (typeof group.id !== 'string' || typeof group.left !== 'string' || !group.left
    || !(group.right === null || typeof group.right === 'string' && group.right.length > 0)
    || typeof group.split !== 'boolean' || group.left === group.right || (group.id !== group.left && group.id !== group.right)
    || (group.focus !== 'left' && group.focus !== 'right') || (!group.right && group.focus === 'right')
    || (group.right !== null && !group.split) || !Number.isFinite(group.ratio) || group.ratio < 20 || group.ratio > 80) return false;
  const ids = members(group);
  return contents.length === ids.length && contents.every((entry, i) => {
    if (entry?.kind === 'file') return !!entry.file?.tab && canReceiveTransferFile(entry.file, options) && entry.file.tab.id === ids[i];
    if (entry?.kind !== 'label') return false;
    const { tag, state } = entry;
    return tag?.libraryId === options.libraryId && tag.usage === 'file_label' && !tag.deleted && typeof tag.name === 'string'
      && (tag.presetKey ? !!findFileLabelPreset(tag.presetKey) : Number.isSafeInteger(tag.id) && tag.id > 0)
      && labelId(tag) === ids[i] && validLabelTransferState(state, options.libraryId);
  });
}

export function useWorkspaceTransferContent(options: Options) {
  const live = useRef(options);
  live.current = options;
  function describe(id: string) {
    const source = live.current;
    const group = locateWorkspaceTab(source.workspace.current.current, id)?.tab;
    const ids = group ? members(group) : [];
    const sides = ids.map(content => {
      const tab = source.files.tabs.find(open => open.id === content);
      if (tab) return { tab, state: describeTransferFile(tab), name: tab.fileName };
      const key = content.startsWith('file-label:') ? content.slice('file-label:'.length) : '';
      const tag = key ? source.labels.get(findFileLabelPreset(key)?.presetKey ?? Number(key)) : undefined;
      return { tag, name: tag?.name };
    });
    const blocked = !group ? '页签已关闭' : sides.find(side => side.state?.reason)?.state?.reason
      ?? (sides.some(side => !side.tab && !side.tag) ? '系统工具页需留在原工作区' : null);
    // Both IPC awaits can outlive the pane or an edit/playback transition.
    function currentMembers() {
      const current = live.current;
      const latest = locateWorkspaceTab(current.workspace.current.current, id)?.tab;
      if (!latest || !group || latest.left !== group.left || latest.right !== group.right || latest.split !== group.split
        || source.labelSessions.scope !== current.labelSessions.scope || source.libraryId !== current.libraryId
        || !current.files.releaseTransferredTab) return null;
      const viewers = sides.map(side => side.tab && describeTransferFile(side.tab));
      if (viewers.some(viewer => viewer?.reason) || sides.some(side => side.tab
        ? !current.files.tabs.includes(side.tab)
        : !side.tag || !current.labels.has(getFileLabelOrderKey(side.tag)))) return null;
      return { current, group: latest, viewers };
    }
    return {
      label: sides.map(side => side.name).filter(Boolean).join(' ｜ '), blocked,
      capture(): FileTransferPayload | null {
        const latest = currentMembers();
        if (!latest || blocked) return null;
        const contents: TransferredContent[] = [];
        for (const [index, side] of sides.entries()) {
          if (side.tag) {
            const state = latest.current.labelSessions.capture(getFileLabelOrderKey(side.tag));
            if (!state) return null;
            contents.push({ kind: 'label', tag: side.tag, state });
          } else {
            const file = latest.viewers[index]?.capture();
            if (!file) return null;
            contents.push({ kind: 'file', file });
          }
        }
        return { libraryId: source.libraryId, group: { ...latest.group }, contents };
      },
      release() {
        const latest = currentMembers();
        if (!latest) return false;
        const { current } = latest;
        flushSync(() => {
          const labels = sides.flatMap(side => side.tag ? [getFileLabelOrderKey(side.tag)] : []);
          if (labels.length) current.removeLabels(labels, new Set(ids));
          for (const key of labels) current.labelSessions.discard(key);
          for (const side of sides) if (side.tab) current.files.releaseTransferredTab!(side.tab.id);
        });
        return true;
      },
    };
  }
  function receive(payload: FileTransferPayload, windowId: string, before: string | null) {
    const target = live.current;
    if (!validTransferGroup(payload, target)) return false;
    const layout = target.workspace.current.current;
    const next = insertTransferredGroup(layout, payload.group, windowId, before);
    if (next === layout) return false;
    const focus = focusedContent(payload.group);
    const ordered = [...payload.contents].sort((a, b) => Number(contentId(a) === focus) - Number(contentId(b) === focus));
    flushSync(() => {
      for (const entry of ordered) {
        if (entry.kind === 'file') receiveTransferFile(entry.file, target);
        else {
          target.labelSessions.prepare(getFileLabelOrderKey(entry.tag), entry.state);
          target.addLabel(entry.tag);
        }
      }
      target.workspace.change(() => next);
      if (windowId === 'main') target.showMain(ordered[ordered.length - 1].kind === 'label');
      else if (target.files.activeTabId) target.files.activateTab(target.files.activeTabId);
    });
    return locateWorkspaceTab(live.current.workspace.current.current, focus)?.windowId === windowId;
  }
  return { describe, receive };
}
