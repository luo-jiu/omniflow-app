import TestRenderer, { act } from 'react-test-renderer';
import { expect, it } from 'vitest';
import { ImageCornerLabels } from './ImageCornerLabels';

it('anchors the dots inside the visible image through rotation, zoom and pan', () => {
  // A pre-tagged thumbnail opens with the image ref attached before the stage ref.
  const stageRef = { current: null };
  const stage = { clientWidth: 900, clientHeight: 600 } as HTMLElement;
  const imageRef = { current: { offsetWidth: 300, offsetHeight: 600, parentElement: stage } as HTMLImageElement };
  const tags = [1, 2, 3].map(id => ({ id, color: '#4CA0FF', name: String(id) }));
  const render = (zoom = 1, x = 0, y = 0, rotateSteps = 0) => (
    <ImageCornerLabels {...{ stageRef, imageRef, tags, zoom, rotateSteps }} offset={{ x, y }} />
  );
  let viewer!: TestRenderer.ReactTestRenderer;
  act(() => { viewer = TestRenderer.create(render()); });
  const corner = () => viewer.root.findAllByType('span')[0]?.props.style;
  expect(corner()).toMatchObject({ right: 308, bottom: 8 });
  act(() => viewer.update(render(1, 0, 0, 1)));
  expect(corner()).toMatchObject({ right: 158, bottom: 158 });
  act(() => viewer.update(render(2, 60, -80)));
  expect(corner()).toMatchObject({ right: 98, bottom: 8 });
  act(() => viewer.update(render(3)));
  expect(corner().right).toBeGreaterThan(44);
  expect(corner().bottom).toBe(8);
  act(() => viewer.update(render(1, -800)));
  expect(corner()).toBeUndefined();
  act(() => viewer.unmount());
});
