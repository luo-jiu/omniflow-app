import { Fragment, type ReactNode } from 'react';
import { workspaceShell, type ShellId } from './registry';

interface ToolbarSlots {
  navigation: ReactNode;
  tabs: ReactNode;
  view: ReactNode;
  media: ReactNode;
}

// Keep keyed controls under the same parent when previewing another shell.
// The view slot owns a portal target and may already contain a focused input.
export function WorkspaceToolbar({ shellId, ...slots }: ToolbarSlots & { shellId: ShellId }) {
  return <>
    <div className="toolbar-left">{slots.navigation}</div>
    <div className="toolbar-spacer">{slots.tabs}</div>
    <div className="toolbar-right">
      {workspaceShell(shellId).toolbarActions.map(name => <Fragment key={name}>{slots[name]}</Fragment>)}
    </div>
  </>;
}
