import TestRenderer, { act } from 'react-test-renderer';
import { expect, it } from 'vitest';
import { WorkspaceToolbar } from './WorkspaceToolbar';
import type { ShellId } from './registry';

it('moves toolbar slots without remounting the view portal or media controls', () => {
  const toolbar = (shellId: ShellId) => (
    <WorkspaceToolbar shellId={shellId} navigation={null} tabs={null}
      view={<div id="view" />} media={<button id="media" />} />
  );
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(toolbar('omniflow.classic')); });
  const controls = () => renderer.root.findByProps({ className: 'toolbar-right' }).children;
  const [view, media] = controls();
  expect(view).toBe(renderer.root.findByProps({ id: 'view' }));
  expect(media).toBe(renderer.root.findByProps({ id: 'media' }));
  act(() => renderer.update(toolbar('omniflow.immersive')));
  expect(controls()[0]).toBe(media);
  expect(controls()[1]).toBe(view);
  act(() => renderer.unmount());
});
