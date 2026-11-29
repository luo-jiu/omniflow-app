import TestRenderer, { act } from 'react-test-renderer';
import { expect, it } from 'vitest';
import { ComicFlipImage } from './ComicFlipImage';

it('anchors a fixed-size badge to the fitted page while panning, zooming and rotating', () => {
  const props = {
    nodeId: 12, src: 'portrait.png', name: '12', offsetX: 32, offsetY: -16, zoom: 2,
    labels: [{ id: 4, name: '红色', color: '#ff403e' }],
  };
  const render = (quarterTurns: number) => <ComicFlipImage {...props} quarterTurns={quarterTurns} />;
  let view!: TestRenderer.ReactTestRenderer;
  act(() => { view = TestRenderer.create(render(0)); });
  expect(view.root.findAllByProps({ className: 'flip-label-layer' })).toHaveLength(0);
  act(() => view.root.findByType('img').props.onLoad({ currentTarget: { naturalWidth: 150, naturalHeight: 300 } }));

  const dimensions = () => view.root.findByProps({ className: 'flip-label-page' }).props.style;
  const width = 'min(100cqw, 50cqh)';
  const height = 'min(100cqh, 200cqw)';
  expect(dimensions()).toEqual({ width, height });
  act(() => view.update(render(1)));
  expect(dimensions()).toEqual({ width: height, height: width });
  expect(view.root.findByType('img').props.style.transform).toBe('translate(32px, -16px) scale(2) rotate(-90deg)');
  expect(view.root.findByProps({ className: 'flip-label-layer' }).props.style.transform).toBe('translate(32px, -16px) scale(2)');
  expect(view.root.findByProps({ className: 'comic-page-labels' }).props.style.transform).toBe('scale(0.5)');
  act(() => view.unmount());
});
